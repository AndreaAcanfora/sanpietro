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


def test_split_by_area_shares_and_order():
    from shapely.geometry import Polygon

    poly = Polygon([(0, 0), (40, 0), (40, 10), (0, 10)])
    parts = ppcs.split_by_area(poly, [100, 300], [1, 0])
    assert [round(p.area) for p in parts] == [100, 300]
    assert parts[0].bounds[2] <= parts[1].bounds[0] + 0.01  # consecutive along the axis
    # a diagonal row (isolato 11 axis): cuts stay perpendicular, areas still match
    parts = ppcs.split_by_area(poly, [50, 50, 300], [0.85, -0.53])
    assert [round(p.area) for p in parts] == [50, 50, 300]
    assert ppcs.split_by_area(poly, [400], [1, 0]) == [poly]


def test_roof_rise_is_contained():
    assert ppcs.roof_rise(4) == 0.72
    assert ppcs.roof_rise(10) == ppcs.ROOF_RISE_MAX_M == 1.5
    assert ppcs.roof_rise(40) == 1.5  # never the fused block's steep roof


def test_floors_for_surveyed_height():
    assert [ppcs.floors_for_height(h) for h in (3.8, 6.2, 7.5, 8.3, 9.8, 14.5)] == [1, 2, 2, 3, 3, 5]


def test_pilot_block_spec_covers_every_umi_once():
    spec = ppcs.load_block_spec(PILOT_CSV.parent / "ppcs_isolato11.json")
    codes = [c for codes in spec["footprints"].values() for c in codes]
    assert len(codes) == len(set(codes)) == 31
    assert set(codes) == set(spec["umis"])
    assert not spec["verified"]  # transcribed heights: recheck before publishing
    assert set(spec["footprint_polys"]) == set(spec["footprints"])


def test_umi_volumes_split_the_fused_footprint():
    from shapely.geometry import Polygon

    spec = ppcs.load_block_spec(PILOT_CSV.parent / "ppcs_isolato11.json")
    fps = {fid: Polygon(pts) for fid, pts in spec["footprint_polys"].items()}
    volumes = ppcs.umi_volumes(spec, fps)
    assert len(volumes) == 31
    by_footprint = {}
    for v in volumes:
        by_footprint.setdefault(v["footprint"], []).append(v)
    for fid, vs in by_footprint.items():
        # the parts tile the footprint (a concave sliver under 2 m2 may drop)
        # and keep the surveyed area shares
        assert abs(sum(v["poly"].area for v in vs) - fps[fid].area) < 2.0
        shares = [v["poly"].area / fps[fid].area for v in vs]
        want = [v["umi"].area_m2 for v in vs]
        want = [w / sum(want) for w in want]
        assert all(abs(a - b) < 0.01 for a, b in zip(shares, want))


def test_facade_code_keeps_ppcs_and_ashlar_offsets():
    import build_facades as bf

    assert bf.code_for(bf.FRONT, 247) == 247
    assert bf.code_for(bf.COMMERCIAL, 247) == 213
    assert bf.code_for(bf.BACK, 213) == 179
    assert bf.code_for(bf.BLIND, 247) == 128  # a PPCS party wall is plain
    assert bf.code_for(bf.FRONT, 230) == 230
    assert bf.code_for(bf.BLIND, 230) == 103
    assert bf.code_for(bf.FRONT, 255) == 255
    assert {247, 213, 179} <= bf.WINDOW_CODES


def test_whole_centre_blocks_data():
    import json
    pipeline = Path(__file__).resolve().parent.parent
    data = json.loads((pipeline / "ppcs_blocks.json").read_text())
    blocks = data["blocks"]
    assert len(blocks) == 108
    umi = [e for b in blocks for e in b["umi"]]
    assert len(umi) == 1357
    applied = [e for e in umi if e["status"] == "applied"]
    assert len(applied) == 1309
    # every applied UMI: surveyed height, official palette colour, polygon
    for e in applied:
        assert e["height"] > 0 and e["poly"] and len(e["poly"]) >= 4
        assert tuple(e["rgb"]) == ppcs.COLOUR_PLAN[e["colour"]]
    # excluded UMI always carry a reason; the church and the theatre are
    # hand models and must never be rebuilt as PPCS volumes
    excluded = {e["code"]: e for e in umi if e["status"] != "applied"}
    assert all(e["reasons"] for e in excluded.values())
    assert "58_08" in excluded and "18_01" in excluded
    entries = ppcs.load_blocks(pipeline)
    assert len(entries) == len(applied)
    assert len({e["block"] for e in entries}) == 107
    # isolato 11 fully applied, heights now from the original All. B1
    by_code = {e["code"]: e for e in entries}
    assert by_code["11_10"]["height"] == 14.5
    assert by_code["11_12"]["height"] == 3.8


def test_whole_centre_umi_table_verified():
    pipeline = Path(__file__).resolve().parent.parent
    umis = ppcs.parse_umi_csv((pipeline / "ppcs_umi.csv").read_text())
    assert len(umis) == 1357
    assert len({u.block for u in umis}) == 108
    assert all(u.verified for u in umis)
    assert all(u.source == "ppcs:all-b1-variante-2024" for u in umis)


def test_weathered_colours_mute_the_official_palette():
    # F6 full red and F2 full yellow come down; hue order survives
    f6 = ppcs.weathered_wall(ppcs.COLOUR_PLAN["F6"])
    assert f6[0] > f6[1] > f6[2] and f6[0] - f6[2] < 100
    f2 = ppcs.weathered_wall(ppcs.COLOUR_PLAN["F2"])
    assert f2[0] >= f2[1] > f2[2]
    # near-white swatches barely move; roofs mute toward warm grey
    assert ppcs.weathered_wall(ppcs.COLOUR_PLAN["F15"])[0] > 240
    roof = ppcs.weathered_roof((181, 85, 58))
    assert roof[0] > roof[1] > roof[2] and roof[0] - roof[2] < 80
    # load_blocks renders weathered, keeps the official swatch alongside
    entries = ppcs.load_blocks(Path(__file__).resolve().parent.parent)
    e = next(e for e in entries if e["colour"] == "F6")
    assert tuple(e["rgb_official"]) == ppcs.COLOUR_PLAN["F6"]
    assert e["rgb"] == ppcs.weathered_wall(ppcs.COLOUR_PLAN["F6"])


def test_party_segments_and_wall_cull():
    from shapely.geometry import Polygon

    def entry(code, x0, height):
        return {"code": code, "height": height,
                "polygon": Polygon([(x0, 0), (x0 + 10, 0), (x0 + 10, -12), (x0, -12)])}  # local x/z, z south

    entries = [entry("a", 0, 6.0), entry("b", 10, 9.0)]
    party = ppcs.party_segments(entries)
    assert party["a"] and party["a"][0]["cover_h"] == 9.0
    assert party["b"] and party["b"][0]["cover_h"] == 6.0

    # build_one: the taller neighbour covers a's whole party wall, so a
    # has one wall quad fewer; b keeps the exposed strip above a's eave
    import numpy as np

    from build_buildings import Mesh, build_one
    from common import ORIGIN

    class Flat:
        def ground_at(self, xs, ys):
            return np.zeros(len(xs))

    def walls(code, x0, height, segs):
        poly = Polygon([(ORIGIN[0] + x0, ORIGIN[1]), (ORIGIN[0] + x0 + 10, ORIGIN[1]),
                        (ORIGIN[0] + x0 + 10, ORIGIN[1] + 12), (ORIGIN[0] + x0, ORIGIN[1] + 12)])
        utm = [(ORIGIN[0] + s["a"][0], ORIGIN[1] - s["a"][1],
                ORIGIN[0] + s["b"][0], ORIGIN[1] - s["b"][1], s["cover_h"])
               for s in segs]
        mesh = Mesh()
        build_one(mesh, poly, 0.0, height, height + 1.0, "pitched",
                  np.array([230, 220, 200], np.float32),
                  np.array([160, 100, 80], np.float32),
                  (ORIGIN[0], ORIGIN[1]), Flat(), ppcs=True,
                  roof_axis=[1.0, 0.0], party=utm)
        pos, _, col, _, _, idx = mesh.arrays()
        tris = idx.reshape(-1, 3)
        return int((col[tris[:, 0], 3] > 0).sum()), int((col[tris[:, 0], 3] == 0).sum())

    wa, ra = walls("a", 0, 6.0, party["a"])
    wb, rb = walls("b", 10, 9.0, party["b"])
    wa0, _ = walls("a", 0, 6.0, [])
    assert wa == wa0 - 4          # party edge (split at the ridge) culled
    assert wb == wa0              # exposed strip kept
    assert ra <= 8 and rb <= 8    # split-earcut roof, no Delaunay fan
