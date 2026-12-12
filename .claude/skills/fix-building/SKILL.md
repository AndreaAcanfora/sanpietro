---
name: fix-building
description: Correct a generated building of the island from open photos (wall, roof or trim colour, eave and ridge height, roof type, windows, shutters, balconies, the openings of a street front, or a row of houses mapped as one block) with a building override in pipeline/overrides/buildings/. Use when a building looks wrong and no hand-made model is needed.
---

# Fix a generated building

The procedural buildings come from OpenStreetMap and the regional DBGT outlines with heights from the LiDAR. A
correction is a JSON file, `pipeline/overrides/buildings/<building id>.json`, applied at the next world build.

## 1. Data

Building corrections need the full world data: `make venv && make world` (once, ~15 min, ~3 GB RAM). The published
world (`make world-release`) is enough only for models.

## 2. Find the building and its photos

- With the MCP server: `find_places` or `buildings_near` (x/z or lat/lon) give the id; `building <id>` gives its
  footprint, heights and facades by compass direction; `photos_for_building <id>` ranks the open photos that see
  it, `get_photo` shows one. A contributor's own photo goes in with `add_own_photo` (GPS from EXIF, CC BY-SA 4.0).
- Without it: the ids and footprints are in `data/work/buildings_catalog.json` (written by `make world`); own
  photos go in `reference/photos/own-<name>.jpg` with a `.json` beside it (copy the fields of an existing one:
  author, licence `CC BY-SA 4.0`, position, heading).
- Only open sources (AGENTS.md). Look at the photo before writing any value; do not guess colours.

## 3. Write the override

Only the fields in `BUILDING_FIELDS` (`pipeline/overrides.py`) are accepted; read their descriptions there.
`sources` is required, each `photo` starting with `commons:`, `mapillary:`, `panoramax:`, `own:`, `survey:`,
`osm:`, `lidar:`, `ortho:`, `dbgt:` or `ppr:`. Colours are `#rrggbb` sampled from the photo (a lit, unshaded part
of the wall); heights are metres above the ground (eave from the photo's floor count and the LiDAR).

```json
{
  "id": "EDIFC_79855",
  "wall_color": "#ead9ad",
  "trim_color": "#c4633f",
  "roof": "flat",
  "eave": 8.8,
  "shutter_color": "#d8c9a3",
  "shutters": "closed",
  "sources": [{"photo": "own:IMG_4121", "note": "front from Piazza San Carlo"}],
  "note": "what was checked, in a sentence",
  "author": "<github user>"
}
```

- A block mapped as one building but made of several houses: `split_x` (local x positions where to cut) and
  `parts` (one style dict per part, west to east; `{}` keeps a part as generated). See
  `pipeline/overrides/buildings/EDIFC_79855.json`.
- A building missing from the data: a file `add_<name>.json` with a `footprint` (see `add_repubblica_bunker.json`).
- `openings`, `front`, `balcony`, `ground_*`, `rustication`, `trim_color` show in the detailed areas only
  (`pipeline/heroes/`, skill `hero-area`).
- A building that a model replaces: not here, see the skill `add-model` (`replaces`, `carve`, `hide`).

## 4. Rebuild and compare

- MCP: `rebuild` (only the touched 1 km chunks, the hero areas and the models), then
  `screenshot(from_photo=<photo id>)` to compare with the photo from the same viewpoint. Iterate.
- By hand: `cd pipeline && ../.venv/bin/python build_buildings.py --chunks <ix>_<iy>` (the building's 1 km chunk,
  `chunk` in the catalog: `ix = floor(x / 1000)`, `iy = floor(-z / 1000)`, north is -z), then
  `../.venv/bin/python build_hero.py` if it is in a detailed area, then look at it (skill `check-in-game`).

## 5. Finish

`.venv/bin/python scripts/check_contribution.py` (or the MCP `check_contribution`) must report `"ok": true`; then the skill
`prepare-pr`. Tell the person that building corrections go online with the next world release (`make world` and a
new `world-YYYYMMDD` release by the maintainer), not at the merge.
