"""Step 1: download every source dataset into data/raw (cached, idempotent).

- island outline, buildings, roads, landuse and trees from OpenStreetMap (Overpass)
- building footprints from the regional DBGT 10k (WFS)
- LiDAR 2008 DTM, DSM and building-only DSM at 1 m (regional download, one ZIP per sheet)
- 2022 orthophoto (regional WMS), fetched later per tile by build_terrain.py
"""
from __future__ import annotations

import json
import zipfile
from concurrent.futures import ThreadPoolExecutor

from common import BBOX_LL, ISLAND_RELATION, RAW, cached, http_get

OVERPASS = "https://overpass-api.de/api/interpreter"
WFS = "https://webgis.regione.sardegna.it/geoserver/wfs"


def overpass(query: str) -> bytes:
    return http_get(OVERPASS, data={"data": query}, timeout=300)


def fetch_osm() -> None:
    s, w, n, e = BBOX_LL
    bb = f"{s},{w},{n},{e}"
    cached(RAW / "osm_island.json", lambda: overpass(f"[out:json][timeout:200];relation({ISLAND_RELATION});out geom;"))
    cached(RAW / "osm_features.json", lambda: overpass(
        f"""[out:json][timeout:250];
        (
          way["building"]({bb}); relation["building"]({bb});
          way["highway"]({bb});
          way["landuse"]({bb}); way["natural"]({bb}); relation["natural"]({bb});
          way["leisure"]({bb}); way["man_made"]({bb}); way["waterway"]({bb});
          node["natural"="tree"]({bb}); way["barrier"]({bb});
        );
        out geom;"""))
    cached(RAW / "osm_places.json", lambda: overpass(
        f"""[out:json][timeout:120];
        (
          node["natural"~"^(peak|cape|bay|beach|cave_entrance)$"]["name"]({bb});
          node["man_made"="lighthouse"]({bb}); way["man_made"="lighthouse"]({bb});
          node["tourism"~"^(viewpoint|attraction)$"]["name"]({bb});
          node["historic"]["name"]({bb});
          node["place"~"^(town|village|hamlet|locality|islet|isolated_dwelling)$"]["name"]({bb});
        );
        out geom;"""))


def wfs_layer(name: str) -> bytes:
    s, w, n, e = BBOX_LL
    return http_get(WFS, params={
        "service": "WFS", "version": "2.0.0", "request": "GetFeature",
        "typeNames": f"dbu:{name}", "outputFormat": "application/json",
        "srsName": "EPSG:7791",
        "bbox": f"{s},{w},{n},{e},urn:ogc:def:crs:EPSG::4326",
    }, timeout=300)


def fetch_dbgt() -> None:
    v = "dbgt_10k_22_v05_"
    for layer in (v + "02_edificio_ingombro_suolo", v + "02_edificio_minore_ingombro_suolo", v + "02_elemento_copertura",
                  v + "01_area_stradale", v + "01_elemento_stradale", v + "01_area_circolazione_pedonale",
                  v + "02_muro_divisione_arc", v + "02_muro_sostegno_arc", v + "02_muro_sostegno_plg",
                  v + "02_opera_portuale_arc", v + "02_opera_portuale_plg", v + "02_elemento_divisorio",
                  v + "06_albero", v + "06_bosco", v + "06_coltura_agricola", v + "06_pascolo_incolto",
                  v + "06_area_verde_plg", v + "04_linea_costa_marina",
                  "QU2k_fasciacostiera2008_DTM_DSM1m"):
        cached(RAW / "dbgt" / f"{layer}.json", lambda layer=layer: wfs_layer(layer))


def fetch_lidar() -> None:
    index = json.loads((RAW / "dbgt" / "QU2k_fasciacostiera2008_DTM_DSM1m.json").read_text())
    jobs = []
    for f in index["features"]:
        p = f["properties"]
        for kind, key in (("dtm", "dtm"), ("dsm", "dsm"), ("dsm_buildings", "dsm_buildi")):
            jobs.append((RAW / "lidar" / kind / f"{p['nomemappa']}.zip", p[key]))

    def get(job):
        path, url = job
        cached(path, lambda: http_get(url, timeout=300))
        with zipfile.ZipFile(path) as z:  # validate
            z.testzip()
        return path

    with ThreadPoolExecutor(4) as ex:
        for i, p in enumerate(ex.map(get, jobs), 1):
            if i % 20 == 0 or i == len(jobs):
                print(f"  lidar {i}/{len(jobs)}")


if __name__ == "__main__":
    print("OSM…"); fetch_osm()
    print("DBGT…"); fetch_dbgt()
    print("LiDAR…"); fetch_lidar()
    print("done")
