"""Publish the hero areas from pipeline/heroes/*.json over a downloaded world release.

The full hero build (build_hero.py) needs the raw regional data (DTM, DBGT, LiDAR),
which only a world release build has. But everything a hero area is made of except
its facade-detail mesh is already in the committed hero JSON: trees, props, benches,
exclusions, planes and the paving surfaces. The paving is draped on the published
terrain tiles instead of the 1 m DTM (the tiles are that DTM sampled every 2 m, and
build_surfaces already lifts paving above the terrain mesh), and clipped to the land
the tiles show above water instead of the DBGT coastline.

So this step, run by build_models.py on every Pages deploy, keeps the published
hero.json and hero/<id>_ground.glb in step with the committed hero JSON: a hero
change merged to main is online minutes later, like a model. The facade-detail
meshes (hero/<id>.glb), wall lanterns, raises and deck cuts stay as the last world
release built them; building corrections and facade details still need make world.
"""
from __future__ import annotations

import json

import numpy as np
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

from build_hero import build_surfaces, load_heroes, quay_land, quay_seaward, top_lift, quay_walls
from common import ORIGIN, OUT, TILE, tile_bounds, tile_key, write_json

N = 129     # heights per tile side (build_terrain.py)


class TileGround:
    """ground_at(easting, northing) from the published terrain tiles, vectorised:
    the Rasters interface build_surfaces needs, without the raw DTM."""

    def __init__(self, root=OUT):
        self.root = root
        self.tiles = {}

    def _tile(self, ix, iy):
        if (ix, iy) not in self.tiles:
            path = self.root / "terrain" / f"{tile_key(ix, iy)}.bin"
            self.tiles[(ix, iy)] = (np.frombuffer(path.read_bytes(), dtype="<i2").reshape(N, N).astype(float) / 100.0
                                    if path.exists() else None)
        return self.tiles[(ix, iy)]

    def ground_at(self, e, n):
        e, n = np.broadcast_arrays(np.asarray(e, float), np.asarray(n, float))
        x, z = e - ORIGIN[0], ORIGIN[1] - n
        out = np.zeros(e.shape)
        ix = np.floor(x / TILE).astype(int)
        iy = np.floor(-z / TILE).astype(int)
        for a in np.unique(ix):
            for b in np.unique(iy):
                m = (ix == a) & (iy == b)
                h = self._tile(int(a), int(b))
                if h is None or not m.any():
                    continue
                x0, _, _, y1 = tile_bounds(int(a), int(b))
                step = TILE / (N - 1)
                c = np.clip((e[m] - x0) / step, 0, N - 1.001)
                r = np.clip((y1 - n[m]) / step, 0, N - 1.001)
                c0, r0 = c.astype(int), r.astype(int)
                fc, fr = c - c0, r - r0
                out[m] = ((h[r0, c0] * (1 - fc) + h[r0, c0 + 1] * fc) * (1 - fr)
                          + (h[r0 + 1, c0] * (1 - fc) + h[r0 + 1, c0 + 1] * fc) * fr)
        return out

    def height(self, x, z):
        return float(self.ground_at([ORIGIN[0] + x], [ORIGIN[1] - z])[0])

    def land(self, bounds):
        """The land inside bounds (local x/z): terrain above water, on the tiles' 2 m grid."""
        minx, minz, maxx, maxz = bounds
        step = TILE / (N - 1)
        xs = np.arange(np.floor(minx / step) * step, maxx + step, step)
        zs = np.arange(np.floor(minz / step) * step, maxz + step, step)
        gx, gz = np.meshgrid(xs, zs)
        h = self.ground_at(ORIGIN[0] + gx.ravel(), ORIGIN[1] - gz.ravel()).reshape(gx.shape)
        cells = [box(x - step / 2, z - step / 2, x + step / 2, z + step / 2)
                 for x, z in zip(gx[h > 0], gz[h > 0])]
        return unary_union(cells).buffer(0.5).simplify(0.5) if cells else Polygon()


def main(root=OUT):
    hero_json = root / "hero.json"
    if not hero_json.exists() or not (root / "terrain").exists():
        print("hero publish: no published world here, skipped")
        return
    published = {a["id"]: a for a in json.loads(hero_json.read_text())}
    heroes = load_heroes()
    planes = [(pl, Polygon(pl["ring"]).buffer(0.01)) for h in heroes for pl in h.get("planes", [])]
    ground = TileGround(root)
    walls_land, walls_sea = quay_walls(heroes, ground.height)
    index = []
    for hero in heroes:
        area = dict(published.get(hero["id"], {"glb": None, "lanterns": [], "raises": [], "deck_cut": []}))
        # whole decks an area draws itself (Molo Tagliafico): the committed deck_cut_extra joins the
        # release's deck_cut here too, or the DBGT deck slab stays drawn round the pier (#357)
        cuts = [list(map(list, ring)) for ring in area.get("deck_cut", [])]
        for ring in hero.get("deck_cut_extra", []):
            ring = [list(map(float, p)) for p in ring]
            if ring not in cuts:
                cuts.append(ring)
        area["deck_cut"] = cuts
        area.update({"id": hero["id"], "name": hero["name"], "x": hero["centre"][0], "z": hero["centre"][1],
                     "exclude": hero["exclude"], "excl": hero.get("exclude_points", []),
                     "benches": hero.get("benches", True),
                     "trees": [{**t, "y": round(ground.height(t["x"], t["z"]), 2)} for t in hero["trees"]],
                     "planes": [{**pl, "lift": top_lift(hero, pl["ring"])} for pl in hero.get("planes", [])]})
        props = []
        for p in hero.get("props", []):
            # y_abs: a prop standing on a plane at a known height (the quay bollards, #357):
            # dy against the tiles sinks it where they fall to the seabed at the quay edge
            q = {**p, "y": round(p["y_abs"] if "y_abs" in p else ground.height(p["x"], p["z"]) + p.get("dy", 0.0), 3)}
            if "x2" in p:   # cables: ground under the far end too
                q["y2"] = round(ground.height(p["x2"], p["z2"]), 3)
            props.append(q)
        area["props"] = props
        if hero.get("surfaces"):
            bounds = unary_union([Polygon(s["polygon"]).buffer(0) for s in hero["surfaces"]]).bounds
            out = root / "hero" / f"{hero['id']}_ground.glb"
            out.parent.mkdir(parents=True, exist_ok=True)
            # the pier outline itself is land (quay_land): the tiles' land stops inside the
            # south/pier-head profile and left sawtooth holes in the paving (#357)
            land = ground.land(bounds).union(quay_land(heroes)).difference(quay_seaward(heroes))
            land = land.union(walls_land).difference(walls_sea)   # up to the quay faces an area draws, not past them
            # on the quay the tiles smooth the deck edge into the water: paving there
            # keeps the deck height, as build_hero does with the DBGT quay polygons
            if build_surfaces(hero, ground, out, land, [(land, 1.0)], planes):
                area["ground"] = f"hero/{hero['id']}_ground.glb"
        else:
            area["ground"] = None
        index.append(area)
        print(f"hero {hero['id']}: {len(area['trees'])} trees, {len(props)} props")
    write_json(hero_json, index)


if __name__ == "__main__":
    main()
