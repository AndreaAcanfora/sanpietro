"""Carloforte PPCS (Piano Particolareggiato del Centro Storico) as a data layer.

The PPCS is a public urban survey of the historic centre: 110 block sheets
(plan 1:500, axonometrics 1:200, photo survey), floor counts, typology and
front catalogues, a colour plan, and All. B1 with the surveyed surface,
volume and height (H_G_UMI) of every Unita Minima di Intervento (UMI).
Issue #261 sequences its use; this module fetches the documents
reproducibly, parses UMI tables, audits the generated building heights
against the surveyed ones on one pilot block (isolato 11), and turns a
block spec (``ppcs_isolato11.json``: which UMI, in street order, each
generated footprint holds) into per-UMI volumes at the surveyed height,
so the generator and the publish-time step (build_ppcs.py) build the
same houses the audit measured.

Provenance rules: PPCS facts and measurements are used with citation
(source prefix ``ppcs:`` in overrides); the drawings themselves are not
copied as textures or models. Values transcribed from an indexed copy of a
document that could not be downloaded carry ``verified=False`` and must be
rechecked against the original PDF before they become building overrides.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import statistics
from dataclasses import asdict, dataclass
from pathlib import Path

# Every document the audit knows about, with the URL it was verified at on
# 2026-12-14. ``expected`` records what that verification found, so a future
# fetch that starts succeeding (or failing) is visible in the manifest diff.
DOCUMENTS = [
    {
        "id": "comune-ppcs-page",
        "filename": "comune-ppcs.html",
        "url": "https://www.comune.carloforte.su.it/it/page/piano-particolareggiato-centro-storico",
        "expected": "200; exposes only the Elenco Elaborati in clear",
    },
    {
        "id": "elenco-elaborati",
        "filename": "00-elenco-elaborati.pdf",
        "url": "https://municipium-images-production.s3-eu-west-1.amazonaws.com/s3/1388/allegati/"
               "documento-pubblico/piano-particolareggiato-centro-storico/00-elenco-elaborati.pdf",
        "expected": "200",
    },
    {
        "id": "tavola-isolato-11",
        "filename": "tav-11_11.pdf",
        "url": "https://carloforte-api.municipiumapp.it/s3/1388/allegati/allegati_pdf/tav-11_11.pdf",
        "expected": "200; plan 1:500, profiles 1:200, photo survey, UMI codes 11_01..11_32",
    },
    {
        "id": "relazione-all-a",
        "filename": "all-a-relazione-generale.pdf",
        "url": "https://carloforte-api.municipiumapp.it/s3/1388/allegati/allegati_pdf/all-a_relazione-generale.pdf",
        "expected": "200",
    },
    {
        "id": "all-b1-umi-heights",
        "filename": "all-b1-umi.pdf",
        "url": "https://ww2.gazzettaamministrativa.it/opencms/export/sites/default/_gazzetta_amministrativa/"
               "amministrazione_trasparente/_sardegna/_carloforte/010_dis_gen/020_att_gen/2016/"
               "Documenti_1454314306025/1472717655266_all._b1_calcolo_delle_superfici_e_dei_volumi_delle_u.m.i._-_stato_attuale.pdf",
        "expected": "download failed 2026-12-14 (empty reply, https and http); indexed copy exists",
    },
    {
        "id": "elaborati-grafici-zip",
        "filename": "1-elaborati-grafici.zip",
        "url": "https://municipium-images-production.s3-eu-west-1.amazonaws.com/s3/1388/allegati/"
               "documento-pubblico/piano-particolareggiato-centro-storico/1-elaborati-grafici.zip",
        "expected": "403 on 2026-12-14",
    },
    {
        "id": "documenti-zip",
        "filename": "3-documenti.zip",
        "url": "https://municipium-images-production.s3-eu-west-1.amazonaws.com/s3/1388/allegati/"
               "documento-pubblico/piano-particolareggiato-centro-storico/3-documenti.zip",
        "expected": "403 on 2026-12-14",
    },
    {
        "id": "cataloghi-tipologie",
        "filename": "5-cataloghi-delle-tipologie-edilizie.pdf",
        "url": "https://municipium-images-production.s3-eu-west-1.amazonaws.com/s3/1388/allegati/"
               "documento-pubblico/piano-particolareggiato-centro-storico/5-cataloghi-delle-tipologie-edilizie.pdf",
        "expected": "403 on 2026-12-14",
    },
    {
        "id": "all-b1-completo-variante",
        "filename": "all-b1-completo.pdf",
        "url": "https://carloforte-api.municipiumapp.it/s3/1388/allegati/allegati_pdf/"
               "all-b1_calcolo-delle-superfici-e-dei-volumi-delle-umi-stato-attuale.pdf",
        "expected": "200; variante 2024, 1357 UMI / 108 isolati (verified 2026-12-14)",
    },
    {
        "id": "tav-8-numero-piani",
        "filename": "tavole/tav-8_numero-dei-piani.pdf",
        "url": "https://carloforte-api.municipiumapp.it/s3/1388/allegati/allegati_pdf/"
               "tav-8_numero-dei-piani.pdf",
        "expected": "200; UMI polygons + floor counts on a UTM grid",
    },
    {
        "id": "piano-del-colore",
        "filename": "11-piano-del-colore.pdf",
        "url": "https://carloforte-api.municipiumapp.it/s3/1388/allegati/allegati_pdf/"
               "11-piano-del-colore.pdf",
        "expected": "200; F1-F15 facade palette with official RGB",
    },
]

USER_AGENT = "sanpietro-pipeline/0.1 (PPCS audit, issue #261)"


def fetch_documents(cache_dir: Path, *, session=None, timeout: int = 120) -> list[dict]:
    """Download every PPCS document into ``cache_dir`` (git-ignored data/).

    Idempotent: a file already in the cache is hashed, not refetched, unless
    it is empty. Failures are recorded in the manifest, never raised: the
    point is an honest, dated record of what is downloadable. Returns the
    manifest entries and writes ``manifest.json`` next to the documents.
    """
    import requests

    cache_dir.mkdir(parents=True, exist_ok=True)
    get = (session or requests).get
    manifest = []
    for doc in DOCUMENTS:
        path = cache_dir / doc["filename"]
        entry = {"id": doc["id"], "url": doc["url"], "expected": doc["expected"],
                 "filename": doc["filename"], "status": None, "bytes": None,
                 "sha256": None, "error": None, "cached": False}
        if path.exists() and path.stat().st_size > 0:
            entry.update(status=200, cached=True)
        else:
            try:
                r = get(doc["url"], timeout=timeout, headers={"User-Agent": USER_AGENT})
                entry["status"] = r.status_code
                if r.status_code == 200 and r.content:
                    path.write_bytes(r.content)
                else:
                    entry["error"] = f"HTTP {r.status_code}"
            except Exception as e:  # network failures are data here, not crashes
                entry["error"] = f"{type(e).__name__}: {e}"
        if path.exists() and path.stat().st_size > 0:
            data = path.read_bytes()
            entry["bytes"] = len(data)
            entry["sha256"] = hashlib.sha256(data).hexdigest()
        manifest.append(entry)
    (cache_dir / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
    return manifest


@dataclass
class Umi:
    """One Unita Minima di Intervento from All. B1 (surveyed state)."""

    block: int            # COD_IS, the isolato number
    code: str             # COD_IS_UMI, e.g. "11_05"
    area_m2: float        # S_UMI
    volume_m3: float      # VOL_UMI
    height_m: float       # H_G_UMI, surveyed height
    source: str = "ppcs:all-b1-2016"
    verified: bool = False  # False: transcribed, recheck on the original PDF

    @property
    def implied_floors(self) -> float:
        """Floors implied by the generator's fixed 3.0 m floor height."""
        return self.height_m / 3.0


def parse_umi_csv(text: str) -> list[Umi]:
    """Parse an All. B1 transcription (the pilot CSV format in this folder).

    Columns: cod_is, cod_umi, cod_is_umi, s_umi_m2, s_l_umi_m2,
    vol_umi_m3, h_g_umi_m, source [, verified]. Decimal commas are accepted
    because the source table is Italian. Scales to every block: rows are
    grouped by the caller on ``block``.
    """
    rows = []
    for r in csv.DictReader(io.StringIO(text)):
        def num(key: str) -> float:
            return float(str(r[key]).replace(",", "."))

        rows.append(Umi(
            block=int(r["cod_is"]),
            code=r["cod_is_umi"].strip(),
            area_m2=num("s_umi_m2"),
            volume_m3=num("vol_umi_m3"),
            height_m=num("h_g_umi_m"),
            source=(r.get("source") or "ppcs:all-b1-2016").strip(),
            verified=str(r.get("verified", "")).strip().lower() in ("1", "true", "yes"),
        ))
    return rows


def partition_row(umi_areas: list[float], footprint_areas: list[float]) -> list[list[int]]:
    """Split an ordered UMI row into consecutive groups, one per footprint.

    The UMI of a block row are ordered along the street (from the PPCS
    profiles) and the generated footprints along the same row, so the join
    is a partition: dynamic programming minimising the total absolute area
    mismatch between each footprint and the sum of its UMI areas. Returns
    groups of UMI indexes, one list per footprint, in order.
    """
    n, m = len(umi_areas), len(footprint_areas)
    if m == 0 or n < m:
        raise ValueError("need at least as many UMI as footprints")
    prefix = [0.0]
    for a in umi_areas:
        prefix.append(prefix[-1] + a)
    # dp[j][i]: best cost assigning the first i UMI to the first j footprints
    inf = float("inf")
    dp = [[inf] * (n + 1) for _ in range(m + 1)]
    cut = [[0] * (n + 1) for _ in range(m + 1)]
    dp[0][0] = 0.0
    for j in range(1, m + 1):
        for i in range(j, n - (m - j) + 1):
            for k in range(j - 1, i):
                if dp[j - 1][k] == inf:
                    continue
                cost = dp[j - 1][k] + abs((prefix[i] - prefix[k]) - footprint_areas[j - 1])
                if cost < dp[j][i]:
                    dp[j][i], cut[j][i] = cost, k
    groups, i = [], n
    for j in range(m, 0, -1):
        k = cut[j][i]
        groups.append(list(range(k, i)))
        i = k
    return groups[::-1]


# A footprint/UMI-group area mismatch above this share makes the join
# ambiguous: the boundary probably does not fall between UMI.
AMBIGUOUS_AREA_SHARE = 0.15
# Proposed height-delta threshold for flagging a generated building for a
# PPCS override in a later PR (issue #261): below it, LiDAR and survey
# agree well enough that the difference is not visible in game.
HEIGHT_FLAG_M = 0.75


@dataclass
class Footprint:
    """One generated building footprint with its LiDAR-derived heights."""

    id: str
    row: str                 # which block row it belongs to, e.g. "NE"/"SW"
    area_m2: float
    eave_m: float | None     # generated eave height above ground
    top_m: float | None      # generated ridge/flat-top height above ground


def audit_block(umis_by_row: dict[str, list[Umi]],
                footprints_by_row: dict[str, list[Footprint]]) -> dict:
    """Join UMI to generated footprints row by row and compare heights.

    For every UMI: the footprint it was assigned to, the join confidence
    (``secure`` when the footprint area matches the assigned UMI area sum
    within AMBIGUOUS_AREA_SHARE, else ``ambiguous``), the surveyed height,
    the generated eave/top of its footprint, and the deltas. UMI in rows
    without footprints are reported ``unmatched`` rather than dropped.
    """
    rows, summary = [], {"secure": 0, "ambiguous": 0, "unmatched": 0}
    for row, umis in umis_by_row.items():
        fps = footprints_by_row.get(row, [])
        if not fps or len(umis) < len(fps):
            for u in umis:
                summary["unmatched"] += 1
                rows.append({**asdict(u), "row": row, "footprint": None,
                             "join": "unmatched", "implied_floors": round(u.implied_floors, 2)})
            continue
        groups = partition_row([u.area_m2 for u in umis], [f.area_m2 for f in fps])
        for fp, group in zip(fps, groups):
            group_area = sum(umis[i].area_m2 for i in group)
            share = abs(group_area - fp.area_m2) / fp.area_m2 if fp.area_m2 else 1.0
            join = "secure" if share <= AMBIGUOUS_AREA_SHARE else "ambiguous"
            for i in group:
                u = umis[i]
                summary[join] += 1
                rows.append({
                    **asdict(u), "row": row, "footprint": fp.id, "join": join,
                    "footprint_area_m2": round(fp.area_m2, 1),
                    "group_area_m2": round(group_area, 1),
                    "area_mismatch_share": round(share, 3),
                    "generated_eave_m": fp.eave_m, "generated_top_m": fp.top_m,
                    "delta_eave_m": round(fp.eave_m - u.height_m, 2) if fp.eave_m is not None else None,
                    "delta_top_m": round(fp.top_m - u.height_m, 2) if fp.top_m is not None else None,
                    "implied_floors": round(u.implied_floors, 2),
                })
    deltas = [r["delta_eave_m"] for r in rows if r.get("delta_eave_m") is not None]
    tops = [r["delta_top_m"] for r in rows if r.get("delta_top_m") is not None]
    summary.update({
        "umi_total": len(rows),
        "delta_eave_median_m": round(statistics.median(deltas), 2) if deltas else None,
        "delta_eave_min_m": min(deltas) if deltas else None,
        "delta_eave_max_m": max(deltas) if deltas else None,
        "delta_top_median_m": round(statistics.median(tops), 2) if tops else None,
        "flagged_over_threshold": sum(1 for d in deltas if abs(d) > HEIGHT_FLAG_M),
        "height_flag_threshold_m": HEIGHT_FLAG_M,
    })
    return {"summary": summary, "umi": rows}


# --------------------------------------------------------------------- volumes

# Carloforte historic-centre roofs (PPCS tav. 11.11 profiles and
# axonometrics): mostly flat terraces behind a parapet, the pitched ones
# low tile slopes. The generator's LiDAR eave/ridge pair on a fused block
# instead gives a steep roof over the whole block depth, which is most of
# what the audit measured (eave 2.66 m low, top 1.41 m high, in median).
# A PPCS volume therefore keeps the surveyed height as its eave and adds
# only a contained rise: a 20-degree slope over the half-depth, capped.
ROOF_PITCH = 0.36          # tan(20 degrees)
ROOF_RISE_MAX_M = 1.5
# Below this rise the roof reads as the flat terrace it mostly is.
ROOF_FLAT_BELOW_M = 0.35


def roof_rise(depth_m: float) -> float:
    """Ridge rise above the surveyed eave for a volume ``depth_m`` deep."""
    return round(min(ROOF_RISE_MAX_M, ROOF_PITCH * depth_m / 2), 2)


def floors_for_height(height_m: float) -> int:
    """Storeys in a surveyed height, at the generator's 3.0 m floor.

    The client shader divides a PPCS wall's eave by this count, so the
    window rows fill the surveyed height exactly (an 8.3 m house is three
    2.77 m storeys) instead of a clipped row under the cornice.
    """
    return max(1, round(height_m / 3.0))


def split_by_area(poly, areas: list[float], axis) -> list:
    """Cut ``poly`` into len(areas) parts along ``axis``, by area share.

    The parts are consecutive along the axis (the block row, NW to SE) and
    each part's area is the footprint's area times the UMI's surveyed area
    share, so a house mapped inside a fused block gets its surveyed size
    even where the block outline and the UMI table disagree in total.
    Cuts are perpendicular to the axis: party walls, not diagonal slices.
    A concave footprint can leave a sliver on the wrong side of a cut; the
    largest piece is kept and the sliver (under ~1 m2 on the pilot) drops.
    Works in any Cartesian frame (UTM in the generator, local x/z at
    publish); ``axis`` must be in the same frame as ``poly``.
    """
    import numpy as np
    from shapely.geometry import Polygon

    if len(areas) == 1:
        return [poly]
    u = np.asarray(axis, float)
    u = u / np.linalg.norm(u)
    coords = np.asarray(poly.exterior.coords)
    proj = coords @ u
    lo, hi = float(proj.min()), float(proj.max())
    total = sum(areas)
    parts, done = [], 0.0
    rest = poly
    for area in areas[:-1]:
        done += area
        want = poly.area * done / total
        # binary-search the cut offset whose NW piece has the wanted area
        a, b = lo, hi
        for _ in range(48):
            mid = (a + b) / 2
            piece = _half_plane(poly, u, mid, keep_below=True)
            if piece.area < want:
                a = mid
            else:
                b = mid
        cut = (a + b) / 2
        piece = _half_plane(rest, u, cut, keep_below=True)
        rest = _half_plane(rest, u, cut, keep_below=False)
        parts.append(_largest(piece))
    parts.append(_largest(rest))
    return parts


def _half_plane(poly, u, offset: float, keep_below: bool):
    """The part of ``poly`` with dot(point, u) <= offset (or >=)."""
    import numpy as np
    from shapely.geometry import Polygon

    minx, miny, maxx, maxy = poly.bounds
    reach = max(maxx - minx, maxy - miny) + abs(offset) + 10.0
    w = np.array([-u[1], u[0]])
    base = u * offset
    corners = [base - w * reach, base + w * reach,
               base + w * reach + (u if keep_below else -u) * -reach * 2,
               base - w * reach + (u if keep_below else -u) * -reach * 2]
    # keep_below keeps the side the axis points away from (the NW piece)
    return poly.intersection(Polygon([tuple(c) for c in corners]))


def _largest(geom):
    polys = [g for g in getattr(geom, "geoms", [geom])
             if g.geom_type == "Polygon" and not g.is_empty]
    return max(polys, key=lambda g: g.area) if polys else geom


def load_block_spec(path: Path) -> dict:
    """A PPCS block spec (ppcs_isolato11.json) with its UMI table loaded.

    Returns the spec dict plus ``umis``: {code: Umi} from the CSV named by
    ``umi_csv`` next to the spec. Every footprint's UMI codes must exist
    in the table; a code missing there is a spec error, not a skip.
    """
    spec = json.loads(Path(path).read_text())
    umis = {u.code: u for u in parse_umi_csv(
        (Path(path).parent / spec["umi_csv"]).read_text())}
    for fid, codes in spec["footprints"].items():
        missing = [c for c in codes if c not in umis]
        if missing:
            raise ValueError(f"{path}: footprint {fid} names UMI {missing} "
                             f"absent from {spec['umi_csv']}")
    spec["umis"] = umis
    return spec


def block_specs(pipeline_dir: Path) -> list[dict]:
    """Every PPCS block spec committed in pipeline/ (ppcs_isolato*.json)."""
    return [load_block_spec(p) for p in sorted(pipeline_dir.glob("ppcs_isolato*.json"))]


def umi_volumes(spec: dict, footprints: dict) -> list[dict]:
    """Per-UMI volumes of one block: [{code, footprint, poly, umi, depth_m}].

    ``footprints`` maps generated footprint id to its polygon (any frame;
    ``spec['axis_local']`` is local x/z, so a UTM caller flips the axis y).
    Footprints of the spec missing from the map are skipped: at publish
    time the world may predate a footprint, and the audit reports it.
    """
    out = []
    for fid, codes in spec["footprints"].items():
        poly = footprints.get(fid)
        if poly is None:
            continue
        umis = [spec["umis"][c] for c in codes]
        parts = split_by_area(poly, [u.area_m2 for u in umis], spec["axis_local"])
        # ridge axis: the fused footprint's own long axis (its street front),
        # unless that points across the block (a deep single-UMI footprint)
        rect = list(poly.minimum_rotated_rectangle.exterior.coords)
        edges = [(rect[i + 1][0] - rect[i][0], rect[i + 1][1] - rect[i][1]) for i in range(2)]
        long_edge = max(edges, key=lambda e: e[0] ** 2 + e[1] ** 2)
        norm = (long_edge[0] ** 2 + long_edge[1] ** 2) ** 0.5
        axis = [long_edge[0] / norm, long_edge[1] / norm]
        spec_axis = spec["axis_local"]
        spec_norm = (spec_axis[0] ** 2 + spec_axis[1] ** 2) ** 0.5
        if abs(axis[0] * spec_axis[0] + axis[1] * spec_axis[1]) / spec_norm < 0.9:
            axis = [spec_axis[0] / spec_norm, spec_axis[1] / spec_norm]
        for umi, part in zip(umis, parts):
            rect = part.minimum_rotated_rectangle
            c = list(rect.exterior.coords)
            sides = [((c[i + 1][0] - c[i][0]) ** 2 + (c[i + 1][1] - c[i][1]) ** 2) ** 0.5
                     for i in range(2)]
            out.append({"code": umi.code, "footprint": fid, "poly": part,
                        "umi": umi, "depth_m": min(sides), "axis": axis})
    return out


# ---------------------------------------------------------- whole centre
# The 2024 variant documents (Municipium) made the whole survey usable:
# All. B1 complete (1357 UMI, 108 isolati), Tav. 8 (numero dei piani) whose
# filled vector polygons are the UMI outlines on a UTM grid, and the Piano
# del colore with its official F1-F15 facade palette. ppcs_extract.py turns
# them into ppcs_umi.csv + ppcs_blocks.json (per-UMI polygon, surveyed
# height, floor count, colour-plan colour, QA status); the assignment of a
# palette colour to a single UMI is deterministic and estimated, because
# the plan assigns colour families, not single houses.
COLOUR_PLAN = {
    "F1": (245, 233, 211), "F2": (250, 219, 124), "F3": (213, 172, 117),
    "F4": (248, 226, 157), "F5": (244, 148, 149), "F6": (187, 64, 43),
    "F7": (252, 190, 177), "F8": (168, 185, 93), "F9": (190, 216, 130),
    "F10": (205, 223, 197), "F11": (208, 220, 228), "F12": (170, 192, 216),
    "F13": (169, 219, 229), "F14": (238, 233, 216), "F15": (251, 255, 252),
}


def _weather(rgb, desaturate: float, mix_to, mix: float) -> list[int]:
    """Desaturate toward luminance, then mix toward a warm neutral."""
    r, g, b = (float(v) for v in rgb)
    luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    out = []
    for v, target in zip((r, g, b), mix_to):
        v = v + (luma - v) * desaturate
        v = v + (target - v) * mix
        out.append(int(round(min(255.0, max(0.0, v)))))
    return out


def weathered_wall(rgb) -> list[int]:
    """A colour-plan facade colour as it reads on a weathered house.

    The official F1-F15 RGB are the fresh-paint swatches; fed raw as
    vertex colours under the game's ACES tonemapping the centre reads
    candy-saturated (F6 a full red, F2 a full yellow). The rendering
    transform is systematic, not new colours: desaturate 25% toward
    luminance, then mix 25% toward warm off-white (242, 238, 230).
    Hue order and variety survive; the swatch stays documented in
    ppcs_blocks.json and COLOUR_PLAN above.
    """
    return _weather(rgb, 0.25, (242, 238, 230), 0.25)


def weathered_roof(rgb) -> list[int]:
    """A sampled roof colour muted to weathered terracotta.

    Roof colours are medians sampled from the 2022 orthophoto, whose
    orange-red tile reads fluorescent at 1:1. Desaturate 35% toward
    luminance, then mix 18% toward warm grey (150, 130, 118).
    """
    return _weather(rgb, 0.35, (150, 130, 118), 0.18)


def party_segments(entries: list[dict]) -> dict[str, list[dict]]:
    """Shared party-wall segments of the applied UMI, by UMI code.

    For every pair of applied polygons sharing more than 0.3 m of
    boundary, each side records the shared segments (local x/z) and the
    neighbour's surveyed eave as ``cover_h``: the wall below the
    neighbour's eave is inside the neighbour's volume and never
    visible, so build_one can start the quad there instead of at the
    ground (or skip it when the neighbour is taller). The neighbour's
    roof rise above its eave is not counted, so the cull is
    conservative and cannot open a hole.
    """
    from shapely.strtree import STRtree

    polys = [e["polygon"] for e in entries]
    tree = STRtree(polys)
    out: dict[str, list[dict]] = {e["code"]: [] for e in entries}
    for i, e in enumerate(entries):
        for j in tree.query(e["polygon"], predicate="intersects"):
            if j == i:
                continue
            shared = e["polygon"].boundary.intersection(polys[j].boundary)
            if shared.length <= 0.3:
                continue
            for geom in getattr(shared, "geoms", [shared]):
                coords = list(getattr(geom, "coords", []))
                for a, b in zip(coords[:-1], coords[1:]):
                    if ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5 > 0.3:
                        out[e["code"]].append(
                            {"a": [a[0], a[1]], "b": [b[0], b[1]],
                             "cover_h": float(entries[j]["height"]),
                             "neighbour": entries[j]["code"]})
    return out


def load_blocks(pipeline_dir: Path) -> list[dict]:
    """Applied UMI volumes of every PPCS block (ppcs_blocks.json).

    Each entry: code, block, height (surveyed eave), floors, colour code,
    rgb, poly (local x/z ring), depth_m and ridge axis from the polygon.
    Excluded UMI (hand model, missing polygon, H=0, area mismatch) are not
    returned: their generated building stays as it is.
    """
    path = pipeline_dir / "ppcs_blocks.json"
    if not path.exists():
        return []
    from shapely.geometry import Polygon

    data = json.loads(path.read_text())
    out = []
    for block in data["blocks"]:
        for e in block["umi"]:
            if e["status"] != "applied" or not e["poly"]:
                continue
            poly = Polygon(e["poly"])
            rect = list(poly.minimum_rotated_rectangle.exterior.coords)
            edges = [(rect[i + 1][0] - rect[i][0], rect[i + 1][1] - rect[i][1])
                     for i in range(2)]
            long_edge = max(edges, key=lambda v: v[0] ** 2 + v[1] ** 2)
            norm = (long_edge[0] ** 2 + long_edge[1] ** 2) ** 0.5 or 1.0
            sides = [(e_[0] ** 2 + e_[1] ** 2) ** 0.5 for e_ in edges]
            out.append({**e, "block": block["block"], "polygon": poly,
                        "rgb_official": e["rgb"],
                        "rgb": weathered_wall(e["rgb"]) if e.get("rgb") else e.get("rgb"),
                        "depth_m": min(sides),
                        "axis": [long_edge[0] / norm, long_edge[1] / norm]})
    return out
