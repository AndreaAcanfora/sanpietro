"""Audit generated building heights against PPCS surveyed UMI heights (#261).

Pilot block: isolato 11, between Via Venezia (NE row, UMI 11_10..11_01
NW->SE) and Via Bruno Danero (SW row, UMI 11_32..11_11 NW->SE), closed SE
by Via Genova. The generated world merges each row into a handful of OSM
footprints; the audit partitions the ordered UMI of each row onto those
footprints by area (see ppcs.partition_row) and compares the surveyed
H_G_UMI with the generated eave/top heights read back from the published
world (collide outlines for the top, building GLB TEXCOORD_1 for the eave,
terrain tiles for the ground).

Inputs are files, so the audit is reproducible offline:
  --umi       All. B1 transcription CSV (default: ppcs_isolato11_umi.csv)
  --osm-xml   OSM API map extract covering the block
              (https://api.openstreetmap.org/api/0.6/map?bbox=8.300,39.138,8.318,39.152)
  --world     published world directory (make world-release)
  --out       output prefix; writes <out>.json and <out>.md

Run from pipeline/:
  ../.venv/bin/python audit_ppcs.py --osm-xml ../data/raw/osm-centro.xml \
      --world ../client/public/world --out ../data/work/ppcs-audit-isolato11
"""
from __future__ import annotations

import argparse
import json
import struct
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

import numpy as np
from pyproj import Transformer
from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree

from common import ORIGIN
from ppcs import Footprint, audit_block, load_block_spec, parse_umi_csv, umi_volumes

# Isolato 11 outline in UTM 32N, from the street centrelines that bound it
# (Via Venezia NW->SE, Via Genova, Via Bruno Danero SE->NW). Buildings whose
# centroid falls inside are the block's generated footprints.
BLOCK_UTM = [(439820, 4333061), (439933, 4332982), (439924, 4332959), (439784, 4333038)]
# Row axis NW->SE for ordering footprints along the block.
AXIS = np.array([0.85, -0.53])
# UMI order along each row, NW->SE, from the PPCS profiles (tav. 11.11).
UMI_ROWS = {
    "NE": [f"11_{i:02d}" for i in range(10, 0, -1)],          # Via Venezia
    "SW": [f"11_{i:02d}" for i in range(32, 10, -1)],         # Via Bruno Danero
}


def osm_footprints(xml_path: Path) -> list[tuple[str, Polygon]]:
    """Building footprints (local metres) inside the pilot block, from OSM XML."""
    root = ET.parse(xml_path).getroot()
    nodes = {int(n.get("id")): (float(n.get("lon")), float(n.get("lat")))
             for n in root.iter("node")}
    tr = Transformer.from_crs(4326, 32632, always_xy=True)
    block = Polygon(BLOCK_UTM)
    out = []
    for w in root.iter("way"):
        tags = {t.get("k"): t.get("v") for t in w.iter("tag")}
        if "building" not in tags:
            continue
        pts = [tr.transform(*nodes[int(nd.get("ref"))]) for nd in w.iter("nd")
               if int(nd.get("ref")) in nodes]
        if len(pts) < 4:
            continue
        poly = Polygon(pts)
        if poly.is_valid and poly.area > 5 and block.contains(poly.centroid):
            local = Polygon([(x - ORIGIN[0], -(y - ORIGIN[1])) for x, y in poly.exterior.coords])
            out.append((f"osmw{w.get('id')}", local))
    return out


def terrain_ground(world: Path, x: float, z: float) -> float:
    """Ground height at local (x, z) from the published terrain tiles."""
    tile, n = 250.0, 129
    ix, iy = int(x // tile), int((-z) // tile)
    h = np.fromfile(world / "terrain" / f"{ix}_{iy}.bin", dtype="<i2").astype(float) / 100
    h = h.reshape(n, n)
    col = (x - ix * tile) / (tile / (n - 1))
    row = ((-(iy + 1) * tile) - z) / (-(tile / (n - 1)))
    c0 = int(min(max(col, 0), n - 2))
    r0 = int(min(max(row, 0), n - 2))
    fc, fr = col - c0, row - r0
    return float((h[r0, c0] * (1 - fc) + h[r0, c0 + 1] * fc) * (1 - fr)
                 + (h[r0 + 1, c0] * (1 - fc) + h[r0 + 1, c0 + 1] * fc) * fr)


def _glb_arrays(path: Path):
    raw = path.read_bytes()
    ln = struct.unpack("<I", raw[12:16])[0]
    gltf = json.loads(raw[20:20 + ln])
    binchunk = raw[20 + ln + 8:]

    def accessor(i: int) -> np.ndarray:
        a = gltf["accessors"][i]
        bv = gltf["bufferViews"][a["bufferView"]]
        dt = {5126: "f4", 5123: "u2", 5125: "u4", 5121: "u1"}[a["componentType"]]
        ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        return np.frombuffer(binchunk, dtype=dt, count=a["count"] * ncomp,
                             offset=bv.get("byteOffset", 0) + a.get("byteOffset", 0)
                             ).reshape(a["count"], ncomp)

    prim = gltf["meshes"][0]["primitives"][0]
    return (accessor(prim["attributes"]["POSITION"]).astype(float),
            accessor(prim["attributes"]["TEXCOORD_1"]).astype(float),
            accessor(prim["attributes"]["COLOR_0"]))


def generated_heights(world: Path, footprints: list[tuple[str, Polygon]]) -> dict[str, tuple]:
    """{footprint id: (eave_m, top_m)} read back from the published world.

    Top: the collide outline overlapping the footprint (ground + ridge or
    eave) minus the terrain ground at the centroid. Eave: the TEXCOORD_1.y
    of the footprint's wall vertices in the building GLB, weighted by wall
    edge length so neighbouring buildings sharing a party wall do not win.
    """
    result = {}
    chunks = {}
    for fid, fp in footprints:
        cx, cy = int(fp.centroid.x // 1000), int((-fp.centroid.y) // 1000)
        chunks.setdefault((cx, cy), []).append((fid, fp))
    for (cx, cy), fps in chunks.items():
        outlines = []
        for o in json.loads((world / "collide" / f"{cx}_{cy}.json").read_text()):
            pts = [(o["p"][i] / 10, o["p"][i + 1] / 10) for i in range(0, len(o["p"]), 2)]
            if len(pts) >= 3:
                outlines.append((Polygon(pts), o["t"]))
        tree = STRtree([o[0] for o in outlines])
        pos, uv1, col = _glb_arrays(world / "buildings" / f"{cx}_{cy}.glb")
        wx, wz = pos[:, 0] + cx * 1000, pos[:, 2] - cy * 1000
        for fid, fp in fps:
            # the building's own outline: mostly inside the footprint, unlike a
            # taller neighbour sharing a party wall (split UMI volumes)
            tops = [outlines[i][1] for i in tree.query(fp, predicate="intersects")
                    if outlines[i][0].intersection(fp).area > 0.5 * outlines[i][0].area]
            ground = terrain_ground(world, fp.centroid.x, fp.centroid.y)
            top = round(max(tops) - ground, 2) if tops else None
            minx, miny, maxx, maxy = fp.bounds
            cand = np.where((wx >= minx - 1) & (wx <= maxx + 1)
                            & (wz >= miny - 1) & (wz <= maxy + 1) & (col[:, 3] > 0))[0]
            weights: Counter = Counter()
            for i in cand:
                if fp.exterior.distance(Point(wx[i], wz[i])) < 0.35:
                    weights[round(float(uv1[i, 1]), 2)] += float(uv1[i, 0])
            eave = weights.most_common(1)[0][0] if weights else None
            result[fid] = (eave, top)
    return result


# Street centrelines bounding the block, in local metres: the NE row fronts
# Via Venezia, the SW row Via Bruno Danero.
STREETS_LOCAL = {
    "NE": [(3070, -561), (3183, -482)],   # Via Venezia NW->SE
    "SW": [(3034, -538), (3174, -459)],   # Via Bruno Danero NW->SE
}


def row_of(fp: Polygon) -> str:
    """NE row (Via Venezia) or SW row (Via Bruno Danero): nearer street wins."""
    from shapely.geometry import LineString

    return min(STREETS_LOCAL,
               key=lambda row: LineString(STREETS_LOCAL[row]).distance(fp.centroid))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--umi", default=str(Path(__file__).parent / "ppcs_isolato11_umi.csv"))
    ap.add_argument("--osm-xml", required=True)
    ap.add_argument("--world", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--umi-volumes", action="store_true",
                    help="audit the per-UMI volumes of the block spec (after build_ppcs) "
                         "instead of the fused generated footprints")
    args = ap.parse_args()

    umis = {u.code: u for u in parse_umi_csv(Path(args.umi).read_text())}
    umis_by_row = {row: [umis[c] for c in codes if c in umis]
                   for row, codes in UMI_ROWS.items()}
    raw_fps = osm_footprints(Path(args.osm_xml))
    if args.umi_volumes:
        spec = load_block_spec(Path(__file__).parent / "ppcs_isolato11.json")
        volumes = umi_volumes(spec, dict(raw_fps))
        raw_fps = [(v["code"], v["poly"]) for v in volumes]
    heights = generated_heights(Path(args.world), raw_fps)
    fps_by_row: dict[str, list[Footprint]] = {"NE": [], "SW": []}
    if args.umi_volumes:
        for row, codes in UMI_ROWS.items():
            for code in codes:
                if code in heights:
                    eave, top = heights[code]
                    fps_by_row[row].append(Footprint(id=code, row=row, area_m2=umis[code].area_m2,
                                                     eave_m=eave, top_m=top))
        # one footprint per UMI in row order: audit_block's partition is the identity
        report = audit_block(umis_by_row, fps_by_row)
        return _write_report(args, report, fps_by_row, after=True)
    for fid, fp in raw_fps:
        eave, top = heights[fid]
        fps_by_row[row_of(fp)].append(Footprint(
            id=fid, row=row_of(fp), area_m2=round(fp.area, 1), eave_m=eave, top_m=top))
    for row in fps_by_row:  # order NW->SE along the block axis
        fps_by_row[row].sort(key=lambda f: np.dot(
            [next(fp.centroid.x for fid, fp in raw_fps if fid == f.id),
             next(fp.centroid.y for fid, fp in raw_fps if fid == f.id)], AXIS))

    report = audit_block(umis_by_row, fps_by_row)
    return _write_report(args, report, fps_by_row, after=False)


def _write_report(args, report, fps_by_row, after: bool) -> None:
    report["footprints"] = {row: [vars(f) for f in fps] for row, fps in fps_by_row.items()}
    report["notes"] = [
        "UMI heights transcribed from the indexed copy of All. B1 (verified=false): "
        "recheck on the original PDF before using them as overrides.",
        "11_18 is on the PPCS sheet but absent from All. B1: not audited.",
        "Generated heights read back from the published world (collide top, GLB eave, "
        "terrain ground)" + (" after the PPCS volumes were applied (build_ppcs.py)."
                             if after else "; the world release predates this audit."),
    ]
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.with_suffix(".json").write_text(json.dumps(report, indent=1, ensure_ascii=False))

    s = report["summary"]
    lines = [
        "# PPCS audit — isolato 11 (pilot, issue #261" + (", after UMI volumes)" if after else " PR 1)"),
        "",
        f"UMI audited: {s['umi_total']} (secure {s['secure']}, ambiguous {s['ambiguous']}, "
        f"unmatched {s['unmatched']}). Generated footprints: "
        f"{sum(len(v) for v in fps_by_row.values())} for {s['umi_total']} UMI.",
        f"Delta generated eave - PPCS height: median {s['delta_eave_median_m']} m, "
        f"range {s['delta_eave_min_m']}..{s['delta_eave_max_m']} m; "
        f"{s['flagged_over_threshold']} UMI beyond the proposed "
        f"{s['height_flag_threshold_m']} m flag threshold.",
        f"Delta generated top - PPCS height: median {s['delta_top_median_m']} m.",
        "",
        "| UMI | row | footprint | join | PPCS H (m) | gen. eave (m) | delta eave | gen. top (m) | delta top | implied floors |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    for r in report["umi"]:
        lines.append(
            f"| {r['code']} | {r['row']} | {r.get('footprint') or '-'} | {r['join']} "
            f"| {r['height_m']} | {r.get('generated_eave_m')} | {r.get('delta_eave_m')} "
            f"| {r.get('generated_top_m')} | {r.get('delta_top_m')} | {r['implied_floors']} |")
    lines += ["", *[f"- {n}" for n in report["notes"]], ""]
    out.with_suffix(".md").write_text("\n".join(lines))
    print("\n".join(lines[:6]))
    print(f"wrote {out.with_suffix('.json')} and {out.with_suffix('.md')}")


if __name__ == "__main__":
    main()
