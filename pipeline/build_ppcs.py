"""PPCS surveyed volumes in the published world (issue #261).

build_buildings.py builds the PPCS UMI volumes when the world is built
again, but the game is published on a world release. This step, run at
publish by build_models.py before the lamps and the facades (which read
the outlines and the walls), makes the same change in the published
files, as build_carved.py does for the models' carves.

Whole historic centre (ppcs_blocks.json, extracted by ppcs_extract.py
from All. B1 + Tav. 8 + Piano del colore): every applied UMI polygon
replaces the generated triangles inside it with a volume at the surveyed
eave, a contained roof rise (ppcs.roof_rise), whole-storey windows
(PPCS wall code 247) and its colour-plan facade colour; roof colour is
sampled from the building being replaced. Excluded UMI (hand model,
missing polygon, H=0, area mismatch) keep their generated building:
only applied polygons are cut out. Hero facade-detail meshes over the
replaced volumes are dropped the same way, so no old skin floats over a
new house; collision outlines gain one outline per UMI, topped at
ground + ridge.

Idempotent in geometry: a second run drops the volumes it built
(their triangles are inside the same polygons) and rebuilds them
identically; facade colours come from the palette each time. Roof
colours are sampled from the building being replaced and weathered
(ppcs.weathered_roof), so a second run over an already-applied world
re-mutes roofs slightly — publish always runs on a fresh world
release, where the sample is the orthophoto median. Party walls start
at the neighbour's surveyed eave where covered (ppcs.party_segments).
The pilot spec path (ppcs_isolato11.json) remains as a fallback when
no blocks file exists.
"""
from __future__ import annotations

import json
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import Polygon
from shapely.ops import unary_union

from audit_ppcs import terrain_ground
from build_buildings import Mesh, build_one
from build_facades import accessor, read_glb
from common import ORIGIN, OUT
from glb import write_glb
from ppcs import (ROOF_FLAT_BELOW_M, block_specs, load_blocks, party_segments,
                  roof_rise, umi_volumes, weathered_roof)

CHUNK = 1000.0
PIPELINE = Path(__file__).parent


class Terrain:
    """build_one's ground_at, from the published terrain tiles (no rasters)."""

    def __init__(self, world: Path):
        self.world = world

    def ground_at(self, xs, ys):
        return np.array([terrain_ground(self.world, x - ORIGIN[0], -(y - ORIGIN[1]))
                         for x, y in zip(xs, ys)])


def _sample_colours(pos, col, cx, cy, poly):
    """(wall rgb, roof rgb) of the generated building inside ``poly`` (local x/z)."""
    wx, wz = pos[:, 0] + cx * CHUNK, pos[:, 2] - cy * CHUNK
    inside = shapely.contains(poly.buffer(0.1), shapely.points(wx, wz))
    walls = col[inside & (col[:, 3] > 0)]
    roofs = col[inside & (col[:, 3] == 0)]
    wall = Counter(map(tuple, walls[:, :3].tolist())).most_common(1)
    wall_rgb = np.array(wall[0][0] if wall else (232, 217, 195), np.float32)
    roof_rgb = (np.median(roofs[:, :3], 0).astype(np.float32) if len(roofs)
                else np.array((181, 85, 58), np.float32))
    return wall_rgb, roof_rgb


def _drop_inside(mesh_arrays, union, offset_x=0.0, offset_z=0.0):
    """Triangles whose centroid is outside ``union`` (local x/z), remapped."""
    pos, nrm, col, uv0, uv1, tris = mesh_arrays
    cent = pos[tris].mean(1)
    inside = shapely.contains(
        union.buffer(0.03),
        shapely.points(cent[:, 0] + offset_x, cent[:, 2] + offset_z))
    keep = tris[~inside]
    mesh = Mesh()
    used = np.unique(keep)
    remap = {old: new for new, old in enumerate(used.tolist())}
    mesh.add(pos[used], nrm[used], col[used], uv0[used], uv1[used],
             np.vectorize(remap.get)(keep))
    return mesh, int(inside.sum())


def _read_chunk(glb_path: Path):
    data, gltf, bin_off = read_glb(glb_path)
    pos, _ = accessor(gltf, data, bin_off, "POSITION")
    nrm, _ = accessor(gltf, data, bin_off, "NORMAL")
    col, _ = accessor(gltf, data, bin_off, "COLOR_0")
    uv0, _ = accessor(gltf, data, bin_off, "TEXCOORD_0")
    if "TEXCOORD_1" in gltf["meshes"][0]["primitives"][0]["attributes"]:
        uv1, _ = accessor(gltf, data, bin_off, "TEXCOORD_1")
    else:  # hero facade meshes carry no wall-edge channel
        uv1 = np.zeros((len(pos), 2), np.float32)
    idx, _ = accessor(gltf, data, bin_off, "indices")
    return pos, nrm, col, uv0, uv1, idx.reshape(-1, 3).astype(np.int64)


def _write_chunk(glb_path: Path, mesh: Mesh):
    pos, nrm, col, uv0, uv1, idx = mesh.arrays()
    write_glb(glb_path, {"POSITION": pos, "NORMAL": nrm, "COLOR_0": col,
                         "TEXCOORD_0": uv0, "TEXCOORD_1": uv1}, idx,
              normalized=("COLOR_0",))
    return len(idx) // 3


def apply_blocks(entries: list[dict], world: Path = OUT) -> dict:
    """Replace the generated centre with the applied PPCS UMI volumes."""
    by_chunk: dict[tuple[int, int], list[dict]] = defaultdict(list)
    for e in entries:
        c = e["polygon"].centroid
        by_chunk[(int(c.x // CHUNK), int((-c.y) // CHUNK))].append(e)
    terrain = Terrain(world)
    party = party_segments(entries)
    grounds = {}
    for e in entries:
        c = e["polygon"].centroid
        grounds[e["code"]] = terrain_ground(world, c.x, c.y)
    union_all = unary_union([e["polygon"] for e in entries])
    stats = {"volumes": 0, "triangles_dropped": 0, "triangles_before": 0,
             "triangles_after": 0, "chunks": {}, "hero_triangles_dropped": 0}
    for (cx, cy), chunk_entries in sorted(by_chunk.items()):
        glb_path = world / "buildings" / f"{cx}_{cy}.glb"
        if not glb_path.exists():
            continue
        arrays = _read_chunk(glb_path)
        pos, col = arrays[0], arrays[2]
        union = unary_union([e["polygon"] for e in chunk_entries])
        roof_rgb = {e["code"]: _sample_colours(pos, col, cx, cy, e["polygon"])[1]
                    for e in chunk_entries}
        stats["triangles_before"] += len(arrays[5])
        mesh, dropped = _drop_inside(arrays, union, cx * CHUNK, -cy * CHUNK)
        stats["triangles_dropped"] += dropped
        base = (ORIGIN[0] + cx * CHUNK, ORIGIN[1] + cy * CHUNK)
        outlines = []
        for e in chunk_entries:
            poly = e["polygon"]
            poly_utm = Polygon([(ORIGIN[0] + x, ORIGIN[1] - z)
                                for x, z in poly.exterior.coords])
            c = poly.centroid
            ground = terrain_ground(world, c.x, c.y)
            eave = float(e["height"])
            rise = roof_rise(e["depth_m"])
            ridge, kind = (None, "flat") if rise < ROOF_FLAT_BELOW_M else (eave + rise, "pitched")
            wall_rgb = np.array(e["rgb"], np.float32)
            # party segments local x/z -> UTM; cover adjusted for the
            # neighbour's ground relative to this house's ground
            segs = [(ORIGIN[0] + s["a"][0], ORIGIN[1] - s["a"][1],
                     ORIGIN[0] + s["b"][0], ORIGIN[1] - s["b"][1],
                     s["cover_h"] + grounds.get(s["neighbour"], ground) - ground)
                    for s in party.get(e["code"], [])]
            build_one(mesh, poly_utm, ground, eave, ridge, kind, wall_rgb,
                      np.array(weathered_roof(roof_rgb[e["code"]]), np.float32),
                      base, terrain, ppcs=True,
                      roof_axis=[e["axis"][0], -e["axis"][1]], party=segs)
            ring = poly.simplify(0.2)
            pts = [n for x, z in ring.exterior.coords
                   for n in (round(x * 10), round(z * 10))]
            outlines.append({"p": pts, "t": round(ground + (ridge or eave), 1)})
            stats["volumes"] += 1
        stats["triangles_after"] += _write_chunk(glb_path, mesh)
        stats["chunks"][f"{cx}_{cy}"] = {"volumes": len(chunk_entries),
                                         "dropped": dropped}
        collide_path = world / "collide" / f"{cx}_{cy}.json"
        if collide_path.exists():
            kept = []
            for o in json.loads(collide_path.read_text()):
                pts = [(o["p"][i] / 10, o["p"][i + 1] / 10)
                       for i in range(0, len(o["p"]), 2)]
                if len(pts) < 3:
                    kept.append(o)
                    continue
                outline = Polygon(pts)
                if (outline.is_valid
                        and outline.intersection(union).area > 0.5 * outline.area):
                    continue
                kept.append(o)
            collide_path.write_text(json.dumps(kept + outlines,
                                               separators=(",", ":")))
            stats["chunks"][f"{cx}_{cy}"]["collide"] = (
                f"{len(kept)} kept + {len(outlines)} UMI")
    # hero facade skins over replaced volumes would float at the old eave
    heroes_dir = PIPELINE / "heroes"
    for hero_json in sorted(heroes_dir.glob("*.json")):
        hero = json.loads(hero_json.read_text())
        glb_path = world / "hero" / f"{hero['id']}.glb"
        if not glb_path.exists():
            continue
        arrays = _read_chunk(glb_path)
        centre = hero.get("centre") or [0, 0]
        mesh, dropped = _drop_inside(arrays, union_all, centre[0], centre[1])
        if dropped:
            _write_chunk(glb_path, mesh)
            stats["hero_triangles_dropped"] += dropped
    return stats


def apply_spec(spec: dict, world: Path = OUT) -> dict:
    """Pilot fallback: one block spec (ppcs_isolato11.json)."""
    footprints = {fid: Polygon(pts) for fid, pts in spec["footprint_polys"].items()}
    volumes = umi_volumes(spec, footprints)
    entries = [{"code": v["code"], "block": spec["block"],
                "height": v["umi"].height_m, "polygon": v["poly"],
                "depth_m": v["depth_m"], "axis": v["axis"],
                "rgb": [232, 217, 195]} for v in volumes]
    # pilot kept the fused colours; sample them per footprint instead
    stats = apply_blocks(entries, world)
    return {"block": spec["block"], "volumes": stats["volumes"],
            "triangles_dropped": stats["triangles_dropped"]}


def main(world: Path = OUT) -> list[dict]:
    if not (world / "buildings").exists():
        print("no building chunks: PPCS volumes not applied")
        return []
    entries = load_blocks(PIPELINE)
    if entries:
        stats = apply_blocks(entries, world)
        blocks = len({e["block"] for e in entries})
        print(f"PPCS centro storico: {stats['volumes']} UMI volumes in "
              f"{blocks} isolati ({stats['triangles_dropped']} generated "
              f"triangles dropped, {stats['hero_triangles_dropped']} hero "
              f"facade triangles dropped)")
        return [stats]
    results = []
    for spec in block_specs(PIPELINE):
        r = apply_spec(spec, world)
        print(f"PPCS isolato {r['block']}: {r['volumes']} UMI volumes "
              f"({r['triangles_dropped']} fused triangles dropped)")
        results.append(r)
    return results


if __name__ == "__main__":
    main()
