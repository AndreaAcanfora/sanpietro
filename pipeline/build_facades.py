"""Facade sides (audit D-001/D-002): which walls get windows, doors and shopfronts.

build_buildings.py gives every wall of a building the same code in the vertex-colour alpha
(255 windows, 230 ashlar + windows, 128 plain, 0 roof), so the client shader drew windows and
door-height ground openings on party walls, blind gables and backs as much as on the street
front. This step runs at publish time from build_models.py, over the published world alone (so
it works on a downloaded world release in the Pages workflow, no world rebuild), and rewrites
only the alpha byte of each wall, side by side:

    255  street front        full windows, one door on the ground floor
    221  commercial front    shopfront + sign band on the ground floor, windows above
    187  back / courtyard    sparse smaller windows, no ground-floor door
    128  blind / plain       no openings (the old plain code: ruins and windowless
                             buildings keep it and are never given windows back)
    230/196/162/103          the same four, in exposed ashlar stone (alpha - 25)
    247/213/179              front/commercial/back of a PPCS surveyed wall (alpha - 8,
                             build_buildings.build_one): the shader fills its surveyed
                             eave with whole storeys; the offset is kept per side here

A side is classified from what stands in front of it, sampled along the wall in the outward
normal's direction, using only published data: the collision outlines (collide/*.json, the
other buildings), the ground masks and hero surfaces (build_lamps.Masks: road and paving) and
the navigation graph's street names (nav.json, for the commercial streets). Probing stops at
the first building met, so a back wall does not become a front because a road runs beyond the
house across the courtyard.

Only alpha bytes change, in place: geometry, colours, UVs, draw calls and file sizes are
untouched, and the classification depends only on data this step does not modify, so running
it again over its own output changes nothing (a wall already blind is plain 128/103 and stays
plain; the other codes are recognised and reclassified to the same side). A world rebuild
resets every wall to 255/230 and the next publish classifies afresh.
"""
from __future__ import annotations

import json
import math
import struct
from collections import Counter
from pathlib import Path

import numpy as np
import shapely
from shapely import STRtree
from shapely.geometry import LineString, Point
from shapely.ops import nearest_points

from build_lamps import HEROES, Masks, buildings as collide_outlines
from common import OUT

CHUNK = 1000.0                    # building chunks, as build_buildings.py / client buildings.ts
TOWN = (3315.0, -650.0)           # Carloforte centre, as build_lamps.TOWN
TOWN_R = 1000.0                   # "in town" for the printed statistics

# wall codes in COLOR_0.a; ashlar stone is the same code minus ASHLAR_OFF (230 was already ashlar)
FRONT, COMMERCIAL, BACK, BLIND = 255, 221, 187, 128
ASHLAR_OFF = 25
PPCS_OFF = 8
WINDOW_CODES = {FRONT, COMMERCIAL, BACK, FRONT - ASHLAR_OFF, COMMERCIAL - ASHLAR_OFF, BACK - ASHLAR_OFF,
                FRONT - PPCS_OFF, COMMERCIAL - PPCS_OFF, BACK - PPCS_OFF}


def code_for(base: int, alpha: int) -> int:
    """The side code ``base`` in the wall's own family: ashlar (-25) or PPCS
    surveyed (-8) walls keep their offset, a blind PPCS party wall is plain."""
    if base == BLIND:
        return BLIND - ASHLAR_OFF if alpha in (FRONT - ASHLAR_OFF, COMMERCIAL - ASHLAR_OFF,
                                               BACK - ASHLAR_OFF) else BLIND
    if alpha in (FRONT - ASHLAR_OFF, COMMERCIAL - ASHLAR_OFF, BACK - ASHLAR_OFF):
        return base - ASHLAR_OFF
    if alpha in (FRONT - PPCS_OFF, COMMERCIAL - PPCS_OFF, BACK - PPCS_OFF):
        return base - PPCS_OFF
    return base

# streets whose ground floors are shops and cafés (audit §6: lungomare, the two piazze,
# Garibaldi, XX Settembre); names as in nav.json. Extend here, not in the shader.
COMMERCIAL_STREETS = {
    "Corso Camillo Benso Conte di Cavour", "Corso Battellieri", "Corso Agostino Tagliafico",
    "Piazza Carlo Emanuele Terzo", "Piazza della Repubblica", "Via Giuseppe Garibaldi",
    "Via Venti Settembre", "Via Roma", "Via Giuseppe Mazzini",
}
COMMERCIAL_REACH = 42.0           # m from the wall to the named street's axis at most (the lungomare is wide)
BLIND_PROBES = (0.5, 0.9)         # m in front of the wall: another building here is a party/blind wall
STREET_PROBES = (0.8, 1.8, 3.2, 5.5, 9.0)   # m in front of the wall, nearest first


def read_glb(path: Path):
    """(bytearray of the file, gltf dict, offset of the BIN chunk's data)."""
    data = bytearray(path.read_bytes())
    if struct.unpack_from("<I", data, 0)[0] != 0x46546C67:
        raise ValueError(f"{path}: not a GLB")
    json_len, json_type = struct.unpack_from("<II", data, 12)
    gltf = json.loads(bytes(data[20:20 + json_len]))
    bin_off = 20 + json_len + 8
    return data, gltf, bin_off


def accessor(gltf: dict, data: bytes, bin_off: int, name: str) -> tuple[np.ndarray, int]:
    """(array, byte offset of its first element in the file) for a primitive attribute / the indices."""
    prim = gltf["meshes"][0]["primitives"][0]
    acc = gltf["accessors"][prim["attributes"][name] if name != "indices" else prim["indices"]]
    view = gltf["bufferViews"][acc["bufferView"]]
    dtype = {5126: "<f4", 5121: "u1", 5123: "<u2", 5125: "<u4"}[acc["componentType"]]
    k = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc["type"]]
    off = bin_off + view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    arr = np.frombuffer(bytes(data), dtype=dtype, count=acc["count"] * k, offset=off).reshape(acc["count"], k)
    return arr, off


def wall_units(gltf: dict, data: bytes, bin_off: int, cx: int, cy: int) -> list[dict]:
    """One entry per wall quad of a chunk: world segment, outward normal, vertices, code.

    build_buildings.py emits each wall as its own quad (two triangles, four unshared vertices,
    the top pair above the bottom pair), so the two triangles of a wall have the same segment
    in plan; units are deduplicated on that segment, which also keeps this true if the quad
    order ever changes."""
    pos, _ = accessor(gltf, data, bin_off, "POSITION")
    nrm, _ = accessor(gltf, data, bin_off, "NORMAL")
    col, _ = accessor(gltf, data, bin_off, "COLOR_0")
    uv1, _ = accessor(gltf, data, bin_off, "TEXCOORD_1")
    idx, _ = accessor(gltf, data, bin_off, "indices")
    tris = idx.reshape(-1, 3).astype(np.int64)
    first = tris[:, 0]
    keep = np.isin(col[first, 3], list(WINDOW_CODES)) & (np.abs(nrm[first, 1]) <= 0.5)
    tris, first = tris[keep], first[keep]          # roofs and plain/ruin walls are not classified
    if not len(tris):
        return []
    nx, nz = nrm[first, 0].astype(float), nrm[first, 2].astype(float)
    norm = np.hypot(nx, nz)
    ok = norm >= 0.5
    tris, first, nx, nz = tris[ok], first[ok], nx[ok] / norm[ok], nz[ok] / norm[ok]
    pts = np.stack([pos[tris, 0] + cx * CHUNK, pos[tris, 2] - cy * CHUNK], axis=2).astype(float)
    ts = pts[:, :, 0] * -nz[:, None] + pts[:, :, 1] * nx[:, None]   # along the wall direction
    lo, hi = np.argmin(ts, axis=1), np.argmax(ts, axis=1)
    rows = np.arange(len(tris))
    p0, p1 = pts[rows, lo], pts[rows, hi]
    keys = np.round(np.column_stack([p0, p1, nx, nz]), 2)
    _, first_of, inverse = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    units = []
    for ui, ti in enumerate(first_of):
        units.append({"p0": tuple(p0[ti]), "p1": tuple(p1[ti]), "n": (float(nx[ti]), float(nz[ti])),
                      "alpha": int(col[first[ti], 3]), "length": float(uv1[first[ti], 0]),
                      "eave": float(uv1[first[ti], 1]), "verts": tris[inverse == ui].ravel().tolist()})
    return units


class Classifier:
    """What stands in front of a wall: other buildings, road/paving, named commercial streets."""

    def __init__(self, root: Path = OUT, heroes: Path = HEROES):
        self.masks = Masks(root, heroes)
        outlines = collide_outlines(root) if (root / "collide").exists() else []
        self.outlines = outlines
        self.tree = STRtree(outlines) if outlines else None
        self.commercial = []
        nav_path = root / "nav.json"
        if nav_path.exists():
            nav = json.loads(nav_path.read_text())
            names, nodes = nav["names"], nav["nodes"]
            for a, b, _flags, _speed, name_idx, _cls in nav["edges"]:
                if names[name_idx] in COMMERCIAL_STREETS:
                    self.commercial.append(LineString([nodes[a], nodes[b]]))
        self.commercial_tree = STRtree(self.commercial) if self.commercial else None

    def inside_buildings(self, x: np.ndarray, z: np.ndarray) -> np.ndarray:
        """points inside any collision outline (the wall's own building is behind the wall, so a
        probe in front of it inside an outline is another building, or a courtyard's far side)"""
        hit = np.zeros(len(x), bool)
        if self.tree is None or not len(x):
            return hit
        pts = shapely.points(x, z)
        # STRtree.query on an array returns (input index, tree index) pairs with a predicate
        pairs = self.tree.query(pts, predicate="within")
        if len(pairs):
            hit[np.unique(pairs[0])] = True
        return hit

    def classify(self, units: list[dict]) -> list[int]:
        """the new alpha code for each wall unit (same order)"""
        if not units:
            return []
        # sample points along every wall, inset from the ends (corners belong to two sides)
        samples, owner = [], []
        for i, u in enumerate(units):
            n = max(1, min(7, round(u["length"] / 2.5)))
            for k in range(n):
                t = (k + 0.5) / n
                samples.append((u["p0"][0] + (u["p1"][0] - u["p0"][0]) * t,
                                u["p0"][1] + (u["p1"][1] - u["p0"][1]) * t, u["n"][0], u["n"][1]))
                owner.append(i)
        s = np.array(samples)
        owner = np.array(owner)
        # every probe of every sample in two batched lookups: inside another building, and on
        # road/paving. Columns are probe distances, nearest first.
        probes = np.array(BLIND_PROBES + STREET_PROBES)
        px = s[:, 0:1] + s[:, 2:3] * probes
        pz = s[:, 1:2] + s[:, 3:4] * probes
        inside = self.inside_buildings(px.ravel(), pz.ravel()).reshape(px.shape)
        blind = inside[:, :len(BLIND_PROBES)].any(axis=1)
        road, paving = self.masks.sample(px[:, len(BLIND_PROBES):].ravel(), pz[:, len(BLIND_PROBES):].ravel())
        on_street = (road | paving).reshape(len(s), len(STREET_PROBES))
        blocked_before = np.zeros_like(on_street)
        blocked_before[:, 1:] = np.maximum.accumulate(inside[:, len(BLIND_PROBES):-1], axis=1)
        street = (on_street & ~blocked_before).any(axis=1)
        per_wall = np.bincount(owner, minlength=len(units))
        blind_frac = np.bincount(owner, weights=blind, minlength=len(units)) / per_wall
        street_frac = np.bincount(owner, weights=street, minlength=len(units)) / per_wall
        codes = []
        for i, u in enumerate(units):
            if blind_frac[i] >= 0.6 and street_frac[i] < 0.3:
                base = BLIND
            elif street_frac[i] >= 0.4:
                base = COMMERCIAL if self.is_commercial(u) else FRONT
            else:
                base = BACK
            codes.append(code_for(base, u["alpha"]))
        return codes

    def is_commercial(self, u: dict) -> bool:
        """a street front on a commercial street: near its axis, roughly parallel to it, and wide
        enough for one shopfront cell (the shader's 3.1 m grid)"""
        if self.commercial_tree is None or u["length"] < 3.1:
            return False
        mx, mz = (u["p0"][0] + u["p1"][0]) / 2, (u["p0"][1] + u["p1"][1]) / 2
        wall = LineString([u["p0"], u["p1"]])
        for j in self.commercial_tree.query(wall.buffer(COMMERCIAL_REACH)):
            edge = self.commercial[j]
            if edge.distance(wall) > COMMERCIAL_REACH:
                continue
            # the street must lie in front of the wall, not behind the block it belongs to
            near = nearest_points(edge, Point(mx, mz))[0]
            vx, vz = near.x - mx, near.y - mz
            dist = math.hypot(vx, vz)
            if dist > 1.0 and (vx * u["n"][0] + vz * u["n"][1]) / dist < 0.35:
                continue
            (ax, az), (bx, bz) = edge.coords[0], edge.coords[-1]
            el = math.hypot(bx - ax, bz - az)
            if el < 1.0:
                continue
            # wall direction vs street direction; a piazza front may meet the axis at any angle
            # where the axis turns, so parallelism is a soft check on long edges only
            dot = abs(((u["p1"][0] - u["p0"][0]) * (bx - ax) + (u["p1"][1] - u["p0"][1]) * (bz - az))
                      / (max(u["length"], 0.1) * el))
            if dot > 0.45 or el < 12.0:
                return True
        return False


def main(root: Path = OUT, heroes: Path = HEROES) -> Counter:
    """Classify every wall of every building chunk under root; returns wall counts by code.
    No buildings published there: nothing to do (a models-only checkout)."""
    chunks = sorted((root / "buildings").glob("*.glb")) if (root / "buildings").exists() else []
    if not chunks:
        print("no building chunks: facades not classified")
        return Counter()
    clf = Classifier(root, heroes)
    stats, town_stats, town_len = Counter(), Counter(), Counter()
    changed = 0
    # every chunk's walls classified in one batch: the mask tiles and outlines are read once
    loaded = []
    all_units = []
    for path in chunks:
        cx, cy = (int(v) for v in path.stem.split("_"))
        data, gltf, bin_off = read_glb(path)
        units = wall_units(gltf, data, bin_off, cx, cy)
        loaded.append((path, data, gltf, bin_off, units))
        all_units.extend(units)
    all_codes = clf.classify(all_units)
    done = 0
    for path, data, gltf, bin_off, units in loaded:
        codes = all_codes[done:done + len(units)]
        done += len(units)
        if not units:
            continue
        _, col_off = accessor(gltf, data, bin_off, "COLOR_0")
        dirty = False
        for u, code in zip(units, codes):
            stats[code] += 1
            mx, mz = (u["p0"][0] + u["p1"][0]) / 2, (u["p0"][1] + u["p1"][1]) / 2
            if math.hypot(mx - TOWN[0], mz - TOWN[1]) <= TOWN_R:
                town_stats[code] += 1
                town_len[code] += u["length"]
            for v in u["verts"]:
                at = col_off + v * 4 + 3
                if data[at] != code:
                    data[at] = code
                    dirty = True
                    changed += 1
        if dirty:
            path.write_bytes(bytes(data))
    label = {FRONT: "front", COMMERCIAL: "commercial", BACK: "back", BLIND: "blind"}
    def summary(counts: Counter, lengths: Counter | None = None) -> str:
        total = sum(counts.values()) or 1
        parts = []
        for base in (FRONT, COMMERCIAL, BACK, BLIND):
            n = counts[base] + counts[base - ASHLAR_OFF]
            extra = f", {lengths[base] + lengths[base - ASHLAR_OFF]:.0f} m" if lengths else ""
            parts.append(f"{label[base]} {n} ({100 * n / total:.1f}%{extra})")
        return "; ".join(parts)
    print(f"facades: {sum(stats.values())} walls — {summary(stats)}")
    print(f"facades in town ({TOWN_R:.0f} m): {sum(town_stats.values())} walls — {summary(town_stats, town_len)}")
    print(f"facades: {changed} vertex alpha bytes rewritten")
    return stats


if __name__ == "__main__":
    main()
