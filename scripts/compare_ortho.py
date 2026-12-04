"""Compare a top-down orthographic render of the game with the 2022 orthophoto of the same box.

    .venv/bin/python scripts/compare_ortho.py NAME X0 Z0 X1 Z1 [PX_PER_M]

X/Z are local coordinates (x east, z south). Needs the dev server on 127.0.0.1:5181.
Writes /tmp/sp/compare/NAME_{ortho,game,side,blend,edges}.png: same box, same scale, north up,
so one pixel of the game is the same ground as one pixel of the photo."""
import io
import os
import subprocess
import sys
from pathlib import Path

import numpy as np
import requests
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ORIGIN = (436750.0, 4332500.0)
WMS = "https://webgis.regione.sardegna.it/geoserverraster/wms"
# relief displacement of the 2022 coastal orthophoto around Carloforte, metres of shift per metre of height:
# the bell tower of San Carlo (27 m, LiDAR) shows its top about 7.4 m east and 1.6 m north of its foot
LEAN = (0.27, -0.06)


def grid(im, x0, z0, s, step=10):
    d = ImageDraw.Draw(im)
    W, H = im.size
    gx = (x0 // step + 1) * step
    while (gx - x0) * s < W:
        X = (gx - x0) * s
        d.line([(X, 0), (X, H)], fill=(255, 255, 0), width=1)
        d.text((X + 2, 2), str(int(gx)), fill=(255, 255, 0))
        gx += step
    gz = (z0 // step + 1) * step
    while (gz - z0) * s < H:
        Y = (gz - z0) * s
        d.line([(0, Y), (W, Y)], fill=(255, 255, 0), width=1)
        d.text((2, Y + 2), str(int(gz)), fill=(255, 255, 0))
        gz += step
    return im


def main():
    name, x0, z0, x1, z1 = sys.argv[1], *map(float, sys.argv[2:6])
    s = float(sys.argv[6]) if len(sys.argv) > 6 else 8.0
    x0, x1 = min(x0, x1), max(x0, x1)
    z0, z1 = min(z0, z1), max(z0, z1)
    W, H = int(round((x1 - x0) * s)), int(round((z1 - z0) * s))
    out = Path("/tmp/sp/compare"); out.mkdir(parents=True, exist_ok=True)
    bbox = (ORIGIN[0] + x0, ORIGIN[1] - z1, ORIGIN[0] + x1, ORIGIN[1] - z0)
    r = requests.get(WMS, params=dict(service="WMS", version="1.1.1", request="GetMap", layers="raster:Mosaico_ortofoto_costa_2022",
                                      styles="", srs="EPSG:7791", bbox=",".join(map(str, bbox)), width=W, height=H, format="image/png"),
                     headers={"User-Agent": "sanpietro-pipeline/0.1"}, timeout=180)
    ortho = Image.open(io.BytesIO(r.content)).convert("RGB")
    ortho.save(out / f"{name}_ortho.png")
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    url = (f"http://127.0.0.1:5181/?nointro&dev&sync=off&nomap&shadows=0&time=12&date=2026-06-21&fly&x={cx}&z={cz}&y=120&pitch=-1.5"
           f"&top={x0},{z0},{x1},{z1}&lean={LEAN[0]},{LEAN[1]}")
    env = dict(os.environ, SHOT_W=str(W), SHOT_H=str(H), PW_FROM=str(Path.home() / "workspace/lume/package.json"))
    subprocess.run(["node", str(ROOT / "scripts/shot.mjs"), url, str(out / f"{name}_game.png"), "240000"], env=env, check=True,
                   cwd=ROOT, timeout=600, capture_output=True)
    game = Image.open(out / f"{name}_game.png").convert("RGB").resize((W, H))
    side = Image.new("RGB", (W * 2 + 10, H), (255, 255, 255))
    side.paste(grid(ortho.copy(), x0, z0, s), (0, 0)); side.paste(grid(game.copy(), x0, z0, s), (W + 10, 0))
    side.save(out / f"{name}_side.png")
    grid(Image.blend(ortho, game, 0.5), x0, z0, s).save(out / f"{name}_blend.png")
    # edges of the game render (buildings, paving borders) drawn in red over the photo
    e = np.array(game.convert("L").filter(ImageFilter.FIND_EDGES)) > 40
    base = np.array(ortho).copy(); base[e] = (255, 0, 0)
    grid(Image.fromarray(base), x0, z0, s).save(out / f"{name}_edges.png")
    # plan: building outlines (red) and hero paving outlines (cyan) as the game draws them
    import json
    plan = ortho.copy(); d = ImageDraw.Draw(plan)
    P = lambda x, z: ((x - x0) * s, (z - z0) * s)
    cat = json.loads((ROOT / "data/work/buildings_catalog.json").read_text())
    for b in cat:
        fp = b["footprint"]
        if any(x0 - 5 < x < x1 + 5 and z0 - 5 < z < z1 + 5 for x, z in fp):
            d.line([P(x, z) for x, z in fp] + [P(*fp[0])], fill=(255, 30, 30), width=2)
            c = P(b["x"], b["z"]); d.text((c[0] - 25, c[1] - 5), b["id"].replace("osmw15717", "").replace("osmw", ""), fill=(255, 80, 80))
    for hp in (ROOT / "pipeline/heroes").glob("*.json"):
        for srf in json.loads(hp.read_text()).get("surfaces", []):
            pts = srf["polygon"]
            if any(x0 - 5 < x < x1 + 5 and z0 - 5 < z < z1 + 5 for x, z in pts):
                d.line([P(x, z) for x, z in pts] + [P(*pts[0])], fill=(0, 230, 255), width=1)
    grid(plan, x0, z0, s, 5).save(out / f"{name}_plan.png")
    print(out / f"{name}_side.png")


if __name__ == "__main__":
    main()
