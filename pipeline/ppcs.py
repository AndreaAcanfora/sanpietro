"""Carloforte PPCS (Piano Particolareggiato del Centro Storico) as a data layer.

The PPCS is a public urban survey of the historic centre: 110 block sheets
(plan 1:500, axonometrics 1:200, photo survey), floor counts, typology and
front catalogues, a colour plan, and All. B1 with the surveyed surface,
volume and height (H_G_UMI) of every Unita Minima di Intervento (UMI).
Issue #261 sequences its use; this module is step 1: fetch the documents
reproducibly, parse UMI tables, and audit the generated building heights
against the surveyed ones on one pilot block (isolato 11) before any
generation change.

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
