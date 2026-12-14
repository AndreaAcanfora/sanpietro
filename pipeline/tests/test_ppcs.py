import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import overrides as ov  # noqa: E402
import ppcs  # noqa: E402

PILOT_CSV = Path(__file__).resolve().parent.parent / "ppcs_isolato11_umi.csv"


def test_parse_pilot_umi_table():
    umis = ppcs.parse_umi_csv(PILOT_CSV.read_text())
    assert len(umis) == 31
    assert all(u.block == 11 for u in umis)
    by_code = {u.code: u for u in umis}
    assert "11_18" not in by_code  # on the sheet, absent from All. B1
    assert by_code["11_10"].height_m == 14.5
    assert by_code["11_12"].height_m == 3.8
    # Transcribed from the indexed copy: never silently verified.
    assert not any(u.verified for u in umis)
    assert all(u.source == "ppcs:all-b1-2016" for u in umis)


def test_parse_decimal_commas_and_verified_flag():
    text = ("cod_is,cod_umi,cod_is_umi,s_umi_m2,s_l_umi_m2,vol_umi_m3,h_g_umi_m,source,verified\n"
            "3,01,3_01,\"120,5\",499,1000,\"8,3\",ppcs:all-b1-2016,true\n")
    (u,) = ppcs.parse_umi_csv(text)
    assert u.area_m2 == 120.5 and u.height_m == 8.3 and u.verified


def test_partition_row_recovers_exact_groups():
    # SW row of isolato 11: the first footprint is exactly UMI 32..26 by area.
    areas = [94, 54, 54, 56, 49, 54, 55, 58, 40]
    groups = ppcs.partition_row(areas, [416, 98])
    assert groups == [list(range(7)), [7, 8]]


def test_partition_row_rejects_impossible_split():
    try:
        ppcs.partition_row([10, 10], [10, 10, 10])
    except ValueError:
        return
    raise AssertionError("expected ValueError")


def test_audit_block_joins_and_deltas():
    umis = [ppcs.Umi(11, "11_32", 94, 782, 8.4), ppcs.Umi(11, "11_31", 54, 428, 8.0),
            ppcs.Umi(11, "11_30", 54, 435, 8.2), ppcs.Umi(11, "11_01", 571, 5056, 8.9)]
    fps = [ppcs.Footprint("osmw1", "SW", 202.0, eave_m=7.6, top_m=9.57),
           ppcs.Footprint("osmw2", "SW", 300.0, eave_m=7.57, top_m=13.44)]
    report = ppcs.audit_block({"SW": umis, "NE": [ppcs.Umi(11, "11_10", 261, 3174, 14.5)]},
                              {"SW": fps})
    s = report["summary"]
    assert s["umi_total"] == 5 and s["unmatched"] == 1
    # First group matches by area (secure), the 571 m2 UMI on a 300 m2
    # footprint does not (ambiguous).
    assert s["secure"] == 3 and s["ambiguous"] == 1
    row = next(r for r in report["umi"] if r["code"] == "11_32")
    assert row["footprint"] == "osmw1" and row["delta_eave_m"] == -0.8
    assert row["delta_top_m"] == 1.17 and row["implied_floors"] == 2.8


def test_ppcs_source_prefixes_are_allowed():
    for ref in ("ppcs:all-b1-2016", "ppcs:tav-11.11", "catalogo:2000226318", "unica:baracca"):
        assert ov.check_sources([{"photo": ref, "note": "surveyed height"}]) == []
    # The forbidden-imagery rule still applies to the new prefixes.
    errs = ov.check_sources([{"photo": "ppcs:x", "note": "checked on Google Street View"}])
    assert any("proprietary" in e for e in errs)


def test_fetch_documents_records_failures(tmp_path):
    class Resp:
        def __init__(self, status, content=b""):
            self.status_code, self.content = status, content

    class Session:
        def get(self, url, timeout, headers):
            if "tav-11" in url:
                return Resp(200, b"%PDF-fake")
            if "gazzetta" in url:
                raise ConnectionError("empty reply")
            return Resp(403, b"forbidden")

    manifest = ppcs.fetch_documents(tmp_path, session=Session())
    by_id = {e["id"]: e for e in manifest}
    assert by_id["tavola-isolato-11"]["bytes"] == 9
    assert by_id["tavola-isolato-11"]["sha256"]
    assert by_id["all-b1-umi-heights"]["error"].startswith("ConnectionError")
    assert by_id["elaborati-grafici-zip"]["status"] == 403
    assert (tmp_path / "manifest.json").exists()
    # Second run reuses the cache instead of refetching.
    again = ppcs.fetch_documents(tmp_path, session=Session())
    assert {e["id"]: e for e in again}["tavola-isolato-11"]["cached"]
