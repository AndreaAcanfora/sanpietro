"""Road signs along the main streets of Carloforte, derived from OpenStreetMap road data.

The 21 sign models in assets/library (sign_stop, sign_give_way, ...) are placeable in edit
mode; this step also stands the main ones permanently along the streets covered by the hero
areas (lungomare, Corso Tagliafico, Via Vittorio Emanuele, the old town, the squares), by
adding props to pipeline/heroes/<id>.json.

Positions are DERIVED from OSM data by rule, not surveyed on site: OSM does not map the real
signs of Carloforte one by one. The rules, all inside hero areas only:

- sign_pedestrian_crossing at every highway=crossing node on a drivable road, one sign each
  side of the road, on the right of each direction of travel, facing the approaching traffic
  (on a one-way street both signs face the traffic);
- sign_stop / sign_give_way where OSM maps highway=stop / highway=give_way nodes (real data,
  direction from the node's direction tag or the one-way street);
- sign_give_way where a minor street (residential, unclassified, living_street, or a tertiary
  that is not itself a main street) joins a main street (primary/secondary/tertiary or one of
  the named main streets), 4 m before the junction on the right of the approaching traffic;
  entries into a roundabout get one too;
- sign_one_way / sign_no_entry where a one-way street meets a main street: one-way at the
  entry, no-entry at the exit, facing the driver who must not enter;
- sign_speed_30 / sign_speed_50 only where OSM tags maxspeed on a main street, where the
  street enters a hero area (no invented limits);
- sign_parking at amenity=parking areas next to a street, facing the street;
- sign_bus_stop at highway=bus_stop nodes.

No no-parking, ZTL, mandatory-turn or bend signs: there is no reliable data for them.

A sign is dropped when it falls outside every hero area, inside a building footprint (after
one retry closer to the kerb), within 2.5 m of an existing prop of the same hero, or too close
to another new sign. At most MAX_SIGNS signs are placed, keeping the highest-priority rules
first (surveyed stop/give-way, crossings, give-way on the named main streets, one-way pairs,
bus stops, parking, speed limits).

Hero extent is the union of the hero's surface polygons buffered by 12 m, plus the
centre+radius circle when radius > 0. A sign inside several heroes goes to the one whose
surfaces are nearest, except that the centro_storico_* heroes are paving layers generated
with no props of their own: a sign that also falls in a detailed-area hero (lungomare, a
square, ...) goes there, and only the signs no other hero covers land in centro_storico_*.

Idempotent: props added here carry "osm_sign": true and are removed before each run, so the
hand-placed props are never touched. The hero scripts in this folder regenerate their JSON
from scratch, so run this step after them. Hero changes go online with the next world
release, not at merge.

Usage:
    python pipeline/heroes/src/segni_stradali.py [--osm PATH] [--summary PATH] [--map PATH]

The OSM extract (town bounding box) is cached in data/raw/osm_paese.json and downloaded from
Overpass when missing. Local coordinates are UTM 32N metres from ORIGIN, x east, z south;
a sign model's face looks along local -z, so with obj.rotation.y = yaw the face points
towards (-sin(yaw), -cos(yaw)) in (x, z).
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

from pyproj import Transformer
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[3]
HEROES = ROOT / "pipeline" / "heroes"
ORIGIN = (436750.0, 4332500.0)          # UTM 32N, as in pipeline/common.py
BBOX = (39.130, 8.292, 39.158, 8.322)  # town: south, west, north, east
OVERPASS = "https://overpass-api.de/api/interpreter"

DRIVABLE = {"primary", "secondary", "tertiary", "unclassified", "residential", "living_street"}
RANK = {"primary": 5, "secondary": 4, "tertiary": 3, "unclassified": 2, "residential": 1,
        "living_street": 0}
WIDTH = {"primary": 7.5, "secondary": 7.0, "tertiary": 6.5, "unclassified": 5.5,
         "residential": 5.0, "living_street": 4.0}
MAIN_NAMES = {"Via Roma", "Corso Agostino Tagliafico", "Corso Tagliafico",
              "Via Vittorio Emanuele", "Via Piave", "Corso Battellieri"}
MINOR = {"residential", "unclassified", "living_street", "tertiary"}
MAX_SIGNS = 140
SOURCE = {"photo": "osm:OpenStreetMap contributors",
          "note": "road sign positions derived from OSM road data (junctions, crossings, "
                  "one-way streets, speed limits, parking, bus stops); not surveyed on site"}

_to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32632", always_xy=True)


def local(lon: float, lat: float) -> tuple[float, float]:
    e, n = _to_utm.transform(lon, lat)
    return (e - ORIGIN[0], -(n - ORIGIN[1]))


def unit(v: tuple[float, float]) -> tuple[float, float]:
    m = math.hypot(*v) or 1.0
    return (v[0] / m, v[1] / m)


def right(t: tuple[float, float]) -> tuple[float, float]:
    """Right-hand side of travel direction t in (x east, z south) coordinates."""
    return (-t[1], t[0])


def yaw_facing(d: tuple[float, float]) -> float:
    """obj.rotation.y so the sign face (local -z) points along unit direction d."""
    return round(math.atan2(-d[0], -d[1]) % (2 * math.pi), 3)


# ---------------------------------------------------------------- OSM data

def download_osm() -> dict:
    import requests
    s, w, n, e = BBOX
    bb = f"{s},{w},{n},{e}"
    queries = [
        f'[out:json][timeout:230];(way["highway"]({bb});'
        f'node["highway"~"^(crossing|stop|give_way|bus_stop)$"]({bb}););out geom;',
        f'[out:json][timeout:230];(way["building"]({bb});way["amenity"="parking"]({bb});'
        f'node["amenity"="parking"]({bb}););out geom;',
    ]
    elements = []
    for q in queries:
        r = requests.post(OVERPASS, data={"data": q}, timeout=240,
                          headers={"User-Agent": "sanpietro-pipeline/0.1"})
        r.raise_for_status()
        elements += r.json()["elements"]
    return {"bbox": list(BBOX), "elements": elements}


class Road:
    def __init__(self, el: dict):
        t = el["tags"]
        self.id = el["id"]
        self.cls = t["highway"]
        self.name = t.get("name", "")
        self.oneway = {"yes": 1, "-1": -1}.get(t.get("oneway", ""), 0)
        self.maxspeed = t.get("maxspeed", "")
        self.roundabout = t.get("junction") == "roundabout"
        try:
            self.width = float(str(t["width"]).replace(",", ".").split()[0])
        except (KeyError, ValueError, IndexError):
            self.width = WIDTH.get(self.cls, 5.0)
        self.node_ids = el["nodes"]
        self.pts = [local(g["lon"], g["lat"]) for g in el["geometry"]]
        self.line = LineString(self.pts)
        # distance of each node along the way
        self.node_dist = [self.line.project(Point(p)) for p in self.pts]

    @property
    def drivable(self) -> bool:
        return self.cls in DRIVABLE

    @property
    def main(self) -> bool:
        return self.drivable and (self.cls in ("primary", "secondary", "tertiary")
                                  or self.name in MAIN_NAMES)

    @property
    def named_main(self) -> bool:
        return self.name in MAIN_NAMES

    @property
    def label(self) -> str:
        return self.name or f"{self.cls} way {self.id}"

    def tangent_at_dist(self, dist: float) -> tuple[float, float]:
        """Unit direction of the way (digitising direction) at distance dist along it."""
        a = self.line.interpolate(max(0.0, dist - 1.5))
        b = self.line.interpolate(min(self.line.length, dist + 1.5))
        return unit((b.x - a.x, b.y - a.y))

    def point_at_dist(self, dist: float) -> tuple[float, float]:
        p = self.line.interpolate(max(0.0, min(self.line.length, dist)))
        return (p.x, p.y)


class Osm:
    def __init__(self, data: dict):
        self.roads: list[Road] = []
        self.sign_nodes: list[dict] = []
        self.buildings: list[Polygon] = []
        self.parkings: list[Polygon] = []
        for el in data["elements"]:
            t = el.get("tags", {})
            if el["type"] == "way" and "highway" in t and len(el.get("geometry", [])) >= 2:
                self.roads.append(Road(el))
            elif el["type"] == "node" and t.get("highway") in ("crossing", "stop", "give_way",
                                                               "bus_stop"):
                self.sign_nodes.append({"id": el["id"], "kind": t["highway"], "tags": t,
                                        "pt": local(el["lon"], el["lat"])})
            elif el["type"] == "way" and ("building" in t or t.get("amenity") == "parking"):
                pts = [local(g["lon"], g["lat"]) for g in el.get("geometry", [])]
                if len(pts) >= 4:
                    poly = Polygon(pts)
                    if poly.is_valid and poly.area > 0:
                        (self.buildings if "building" in t else self.parkings).append(poly)
            elif el["type"] == "node" and t.get("amenity") == "parking":
                self.parkings.append(Point(local(el["lon"], el["lat"])).buffer(6))
        self.node_roads: dict[int, list[Road]] = defaultdict(list)
        for r in self.roads:
            for nid in r.node_ids:
                self.node_roads[nid].append(r)
        self.building_tree = STRtree(self.buildings)
        self.drivable_roads = [r for r in self.roads if r.drivable]
        self.road_tree = STRtree([r.line for r in self.drivable_roads])

    def in_building(self, pt: tuple[float, float]) -> bool:
        p = Point(pt)
        return any(self.buildings[i].contains(p)
                   for i in self.building_tree.query(p, predicate="within"))

    def nearest_road(self, pt: tuple[float, float]) -> tuple[Road, float, float]:
        """Nearest drivable road, distance to it, distance along it of the nearest point."""
        p = Point(pt)
        i = self.road_tree.nearest(p)
        road = self.drivable_roads[i]
        return road, road.line.distance(p), road.line.project(p)


# ---------------------------------------------------------------- heroes

class Hero:
    def __init__(self, path: Path):
        self.path = path
        self.raw = path.read_text()
        self.data = json.loads(self.raw)
        self.id = self.data["id"]
        surfaces = [Polygon(s["polygon"]) for s in self.data.get("surfaces", [])
                    if len(s.get("polygon", [])) >= 3]
        surfaces = [p for p in surfaces if p.is_valid and p.area > 0]
        self.surfaces = unary_union(surfaces) if surfaces else Polygon()
        extent = self.surfaces.buffer(12) if surfaces else Polygon()
        if self.data.get("radius", 0) > 0:
            extent = extent.union(Point(self.data["centre"]).buffer(self.data["radius"]))
        self.extent = extent
        self.existing = [p for p in self.data.get("props", []) if not p.get("osm_sign")]
        self.prop_tree = (STRtree([Point(p["x"], p["z"]) for p in self.existing])
                          if self.existing else None)

    def write(self, signs: list[dict]) -> None:
        props = [p for p in self.data.get("props", []) if not p.get("osm_sign")]
        props += [{"asset": s["asset"], "x": round(s["x"], 2), "z": round(s["z"], 2),
                   "yaw": s["yaw"], "dy": 0, "osm_sign": True} for s in signs]
        self.data["props"] = props
        sources = [s for s in self.data.get("sources", []) if s.get("photo") != SOURCE["photo"]]
        if signs:
            sources.append(SOURCE)
        self.data["sources"] = sources
        if self.raw.startswith('{"'):   # centro_storico_*.json are compact
            text = json.dumps(self.data, ensure_ascii=False, separators=(",", ":")) + "\n"
        else:
            text = json.dumps(self.data, indent=1, ensure_ascii=False) + "\n"
        if text != self.raw:
            self.path.write_text(text)


# ---------------------------------------------------------------- candidates

# priority tiers, lowest first: surveyed signs, crossings, give-way on the named main
# streets, one-way pairs, other give-way, bus stops, parking, speed limits
TIER = {"stop": 0, "give_way_node": 0, "crossing": 1, "give_way_named": 2, "one_way": 3,
        "no_entry": 3, "give_way": 4, "bus_stop": 5, "parking": 6, "speed": 7}


def candidate(asset, base, travel, offset, rule, street, face=None, side=1):
    """Sign on the right of travel (side=-1 for the left), facing the approaching traffic
    unless face (unit direction the face points to) is given. Carries a fallback position
    closer to the kerb for the building check."""
    r = right(travel)
    pos = (base[0] + side * r[0] * offset, base[1] + side * r[1] * offset)
    fallback = (base[0] + side * r[0] * (offset - 0.4), base[1] + side * r[1] * (offset - 0.4))
    d = face if face is not None else (-travel[0], -travel[1])
    return {"asset": asset, "x": pos[0], "z": pos[1], "fallback": fallback,
            "yaw": yaw_facing(d), "rule": rule, "street": street,
            "tier": TIER[rule.split(":")[0]]}


def containing_road(osm: Osm, node_id: int) -> Road | None:
    roads = [r for r in osm.node_roads.get(node_id, []) if r.drivable]
    return max(roads, key=lambda r: RANK[r.cls]) if roads else None


def node_dist_on(road: Road, node_id: int) -> float:
    return road.node_dist[road.node_ids.index(node_id)]


def gen_crossings(osm: Osm, out: list, stats: Counter):
    for n in osm.sign_nodes:
        if n["kind"] != "crossing":
            continue
        road = containing_road(osm, n["id"])
        if road is None:
            stats["crossing not on a drivable road"] += 1
            continue
        t = road.tangent_at_dist(node_dist_on(road, n["id"]))
        off = road.width / 2 + 0.7
        if road.oneway:
            flow = t if road.oneway > 0 else (-t[0], -t[1])
            out.append(candidate("sign_pedestrian_crossing", n["pt"], flow, off,
                                 "crossing", road.label))
            out.append(candidate("sign_pedestrian_crossing", n["pt"], flow, off,
                                 "crossing", road.label, side=-1))
        else:
            for travel in (t, (-t[0], -t[1])):
                out.append(candidate("sign_pedestrian_crossing", n["pt"], travel, off,
                                     "crossing", road.label))


def gen_stop_giveway_nodes(osm: Osm, out: list, stats: Counter):
    for n in osm.sign_nodes:
        if n["kind"] not in ("stop", "give_way"):
            continue
        road = containing_road(osm, n["id"])
        if road is None:
            stats[f"{n['kind']} node not on a drivable road"] += 1
            continue
        t = road.tangent_at_dist(node_dist_on(road, n["id"]))
        direction = n["tags"].get("direction")
        if direction == "backward" or (direction is None and road.oneway < 0):
            t = (-t[0], -t[1])
        asset = "sign_stop" if n["kind"] == "stop" else "sign_give_way"
        out.append(candidate(asset, n["pt"], t, road.width / 2 + 0.7,
                             "stop" if n["kind"] == "stop" else "give_way_node", road.label))


def gen_give_way_junctions(osm: Osm, out: list, stats: Counter):
    surveyed = [n["pt"] for n in osm.sign_nodes if n["kind"] in ("stop", "give_way")]
    for node_id, roads in osm.node_roads.items():
        mains = [r for r in roads if r.main or r.roundabout]
        if not mains:
            continue
        for minor in roads:
            if not minor.drivable or minor.cls not in MINOR or minor.roundabout:
                continue
            for main in mains:
                if main is minor:
                    continue
                if minor.name and minor.name == main.name:
                    continue            # same street, segmented
                if main.roundabout:
                    pass                # every entry into a roundabout gives way
                elif minor.named_main:
                    continue            # main street joining a main street: equal priority
                elif minor.cls == "tertiary" and not main.named_main:
                    continue            # tertiary into unnamed tertiary: equal priority
                idx = minor.node_ids.index(node_id)
                node_pt = minor.pts[idx]
                if any(math.dist(node_pt, p) < 6 for p in surveyed):
                    stats["give-way junction already has a surveyed stop/give-way"] += 1
                    continue
                # each segment of the minor street incident at the junction is an approach
                for seg_end in (idx - 1, idx + 1):
                    if not 0 <= seg_end < len(minor.pts):
                        continue
                    # traffic must be able to approach the junction along this segment
                    if minor.oneway:
                        flow_towards = (minor.oneway > 0) == (seg_end < idx)
                        if not flow_towards:
                            continue
                    dist = minor.node_dist[idx]
                    back = dist - 4 if seg_end < idx else dist + 4
                    if back < 0 or back > minor.line.length:
                        stats["give-way approach shorter than 4 m"] += 1
                        continue
                    base = minor.point_at_dist(back)
                    t = minor.tangent_at_dist(back)
                    travel = t if seg_end < idx else (-t[0], -t[1])
                    rule = "give_way_named" if (main.named_main or main.roundabout) else "give_way"
                    c = candidate("sign_give_way", base, travel, minor.width / 2 + 0.7,
                                  rule, minor.label)
                    c["junction"] = (f"{minor.label} -> {main.label}"
                                     + (" (roundabout)" if main.roundabout else ""))
                    out.append(c)
                break                   # one main street per minor street is enough


def gen_oneway(osm: Osm, out: list, stats: Counter):
    for road in osm.drivable_roads:
        if not road.oneway:
            continue
        ends = [(road.node_ids[0], True), (road.node_ids[-1], False)]  # (node, is_start)
        for node_id, is_start in ends:
            entry = is_start == (road.oneway > 0)
            others = [r for r in osm.node_roads[node_id]
                      if r is not road and r.main and not (road.name and r.name == road.name)]
            if not others:
                continue
            dist = 2.0 if is_start else road.line.length - 2.0
            if road.line.length < 6:
                continue
            base = road.point_at_dist(dist)
            t = road.tangent_at_dist(dist)
            travel = t if road.oneway > 0 else (-t[0], -t[1])
            if entry:
                out.append(candidate("sign_one_way", base, travel, road.width / 2 + 0.7,
                                     "one_way", road.label))
            else:
                # on the right of the driver who must not enter: left of the flow,
                # face pointing out of the street towards the main street
                out.append(candidate("sign_no_entry", base, travel, road.width / 2 + 0.7,
                                     "no_entry", road.label, face=travel, side=-1))


def gen_speed(osm: Osm, heroes: list[Hero], out: list, stats: Counter):
    by_street: dict[tuple, list[Road]] = defaultdict(list)
    for road in osm.drivable_roads:
        if road.main and road.maxspeed in ("30", "50"):
            by_street[(road.label, road.maxspeed)].append(road)
    for (label, limit), roads in by_street.items():
        for road in roads:
            directions = [1] if road.oneway > 0 else [-1] if road.oneway < 0 else [1, -1]
            for sign in directions:
                # walk the street in the direction of travel; a sign where it enters a hero
                length = road.line.length
                steps = max(2, int(length // 2))
                inside = None
                for i in range(steps + 1):
                    dist = length * i / steps if sign > 0 else length * (1 - i / steps)
                    pt = road.point_at_dist(dist)
                    hero = next((h for h in heroes if h.extent.contains(Point(pt))), None)
                    if hero is not None and (inside is None or hero.id != inside):
                        t = road.tangent_at_dist(dist)
                        travel = t if sign > 0 else (-t[0], -t[1])
                        out.append(candidate(f"sign_speed_{limit}", pt, travel,
                                             road.width / 2 + 0.7, "speed", label))
                    inside = hero.id if hero else None


def gen_parking(osm: Osm, out: list, stats: Counter):
    for poly in osm.parkings:
        road, dist, along = osm.nearest_road((poly.centroid.x, poly.centroid.y))
        if dist > 25:
            stats["parking not next to a street"] += 1
            continue
        road_pt = road.point_at_dist(along)
        # point of the parking boundary nearest the street
        boundary = poly.exterior
        near = boundary.interpolate(boundary.project(Point(road_pt)))
        base = (near.x, near.y)
        face = unit((road_pt[0] - base[0], road_pt[1] - base[1]))
        c = candidate("sign_parking", base, (-face[0], -face[1]), 0.0, "parking", road.label,
                      face=face)
        c["fallback"] = base
        out.append(c)


def gen_bus_stops(osm: Osm, out: list, stats: Counter):
    for n in osm.sign_nodes:
        if n["kind"] != "bus_stop":
            continue
        road, dist, along = osm.nearest_road(n["pt"])
        if dist > 20:
            stats["bus stop far from a drivable road"] += 1
            continue
        base = road.point_at_dist(along)
        t = road.tangent_at_dist(along)
        if road.oneway:
            travel = t if road.oneway > 0 else (-t[0], -t[1])
        else:
            # the stop is on the right of the traffic it serves
            side = (n["pt"][0] - base[0]) * right(t)[0] + (n["pt"][1] - base[1]) * right(t)[1]
            travel = t if side >= 0 else (-t[0], -t[1])
        out.append(candidate("sign_bus_stop", base, travel, road.width / 2 + 0.7,
                             "bus_stop", road.label))


# ---------------------------------------------------------------- placement

def place(osm: Osm, heroes: list[Hero], candidates: list[dict], stats: Counter) -> list[dict]:
    candidates.sort(key=lambda c: (c["tier"], c["asset"], c["street"], c["x"], c["z"]))
    placed: list[dict] = []
    for c in candidates:
        if len(placed) >= MAX_SIGNS:
            stats["over the sign cap"] += 1
            continue
        for attempt, (x, z) in enumerate(((c["x"], c["z"]), c["fallback"])):
            pt = Point(x, z)
            inside = [h for h in heroes if h.extent.contains(pt)]
            if not inside:
                if attempt == 0:
                    stats["outside every hero area"] += 1
                break
            hero = min(inside, key=lambda h: (h.id.startswith("centro_storico"),
                                              h.surfaces.distance(pt), h.extent.area))
            if osm.in_building((x, z)):
                if attempt == 0 and c["fallback"] != (c["x"], c["z"]):
                    continue            # retry closer to the kerb
                stats["inside a building"] += 1
                break
            if hero.prop_tree is not None and any(
                    math.dist((x, z), (hero.existing[i]["x"], hero.existing[i]["z"])) < 2.5
                    for i in hero.prop_tree.query(pt.buffer(2.5))):
                stats["within 2.5 m of an existing prop"] += 1
                break
            clash = None
            for p in placed:
                d = math.dist((x, z), (p["x"], p["z"]))
                if d < 2.0:
                    clash = "within 2 m of another new sign"
                elif c["asset"] == p["asset"] and c["street"] == p["street"]:
                    limit = 120.0 if c["rule"] == "speed" else 6.0
                    if d < limit:
                        clash = f"same sign on the same street within {limit:g} m"
                if clash:
                    break
            if clash:
                stats[clash] += 1
                break
            placed.append({**c, "x": x, "z": z, "hero": hero.id})
            break
    return placed


# ---------------------------------------------------------------- map

SIGN_COLOURS = {
    "sign_stop": (200, 30, 30), "sign_give_way": (230, 110, 20),
    "sign_pedestrian_crossing": (20, 90, 200), "sign_one_way": (20, 140, 160),
    "sign_no_entry": (160, 20, 120), "sign_speed_30": (90, 160, 40),
    "sign_speed_50": (40, 120, 60), "sign_parking": (70, 70, 200),
    "sign_bus_stop": (150, 100, 20),
}


def draw_map(osm: Osm, heroes: list[Hero], placed: list[dict], path: Path):
    from PIL import Image, ImageDraw, ImageFont
    area = unary_union([h.extent for h in heroes if not h.extent.is_empty]).buffer(70)
    x0, z0, x1, z1 = area.bounds
    scale = min(1500 / (x1 - x0), 1250 / (z1 - z0))
    W, H = int((x1 - x0) * scale) + 40, int((z1 - z0) * scale) + 190
    img = Image.new("RGB", (W, H), "white")
    dr = ImageDraw.Draw(img, "RGBA")

    def px(p):
        return (20 + (p[0] - x0) * scale, 20 + (p[1] - z0) * scale)

    for h in heroes:                    # hero areas
        geoms = h.extent.geoms if h.extent.geom_type == "MultiPolygon" else [h.extent]
        for g in geoms:
            if g.is_empty:
                continue
            dr.polygon([px(c) for c in g.exterior.coords], fill=(255, 240, 180, 110),
                       outline=(200, 160, 60, 255))
    for b in osm.buildings:
        dr.polygon([px(c) for c in b.exterior.coords], fill=(228, 228, 228))
    for r in osm.roads:
        wdt = 3 if r.main else 2 if r.drivable else 1
        col = (150, 150, 150) if r.drivable else (205, 205, 205)
        dr.line([px(p) for p in r.pts], fill=col, width=wdt)
    counts = Counter(s["asset"] for s in placed)
    for s in placed:
        cx, cy = px((s["x"], s["z"]))
        col = SIGN_COLOURS.get(s["asset"], (0, 0, 0))
        dr.ellipse([cx - 6, cy - 6, cx + 6, cy + 6], fill=col, outline="white", width=2)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 20)
        bold = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 24)
    except OSError:
        font = bold = ImageFont.load_default()
    ly = H - 165
    dr.text((20, ly), f"Cartelli derivati da OSM nelle aree hero (giallo): {len(placed)}",
            fill="black", font=bold)
    lx = 20
    for asset in sorted(counts):
        col = SIGN_COLOURS.get(asset, (0, 0, 0))
        label = f"{asset.replace('sign_', '')}: {counts[asset]}"
        if lx + 30 + dr.textlength(label, font=font) > W - 10:
            lx, ly = 20, ly + 34
        dr.ellipse([lx, ly + 38, lx + 16, ly + 54], fill=col, outline="white", width=2)
        dr.text((lx + 22, ly + 36), label, fill="black", font=font)
        lx += 40 + dr.textlength(label, font=font)
    img.save(path)


# ---------------------------------------------------------------- main

def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--osm", type=Path, default=ROOT / "data" / "raw" / "osm_paese.json",
                    help="cached OSM extract (downloaded from Overpass when missing)")
    ap.add_argument("--heroes", type=Path, default=HEROES)
    ap.add_argument("--summary", type=Path, help="write placements summary JSON here")
    ap.add_argument("--map", type=Path, help="write preview map PNG here")
    args = ap.parse_args(argv)

    if args.osm.exists():
        data = json.loads(args.osm.read_text())
    else:
        data = download_osm()
        args.osm.parent.mkdir(parents=True, exist_ok=True)
        args.osm.write_text(json.dumps(data))
    osm = Osm(data)
    heroes = [Hero(p) for p in sorted(args.heroes.glob("*.json"))]

    stats: Counter = Counter()
    candidates: list[dict] = []
    gen_stop_giveway_nodes(osm, candidates, stats)
    gen_crossings(osm, candidates, stats)
    gen_give_way_junctions(osm, candidates, stats)
    gen_oneway(osm, candidates, stats)
    gen_bus_stops(osm, candidates, stats)
    gen_parking(osm, candidates, stats)
    gen_speed(osm, heroes, candidates, stats)
    placed = place(osm, heroes, candidates, stats)

    by_hero: dict[str, list[dict]] = defaultdict(list)
    for s in placed:
        by_hero[s["hero"]].append(s)
    for hero in heroes:
        hero.write(sorted(by_hero.get(hero.id, []),
                          key=lambda s: (s["asset"], s["x"], s["z"])))

    print(f"{len(placed)} signs placed from {len(candidates)} candidates")
    for asset, n in sorted(Counter(s['asset'] for s in placed).items()):
        print(f"  {asset}: {n}")
    for hero_id, signs in sorted(by_hero.items()):
        print(f"  {hero_id}: {len(signs)}")
    for reason, n in sorted(stats.items()):
        print(f"  dropped, {reason}: {n}")

    if args.summary:
        summary = {
            "source": "positions derived from OpenStreetMap road data by rule; not surveyed",
            "total": len(placed),
            "by_asset": dict(sorted(Counter(s['asset'] for s in placed).items())),
            "by_hero": {h: len(v) for h, v in sorted(by_hero.items())},
            "dropped": dict(sorted(stats.items())),
            "placements": [{"hero": s["hero"], "asset": s["asset"], "x": round(s["x"], 2),
                            "z": round(s["z"], 2), "yaw": s["yaw"], "rule": s["rule"],
                            "street": s["street"],
                            **({"junction": s["junction"]} if "junction" in s else {})}
                           for s in sorted(placed, key=lambda s: (s["hero"], s["asset"],
                                                                  s["x"], s["z"]))],
        }
        args.summary.write_text(json.dumps(summary, indent=1, ensure_ascii=False) + "\n")
    if args.map:
        draw_map(osm, heroes, placed, args.map)
    return 0


if __name__ == "__main__":
    sys.exit(main())
