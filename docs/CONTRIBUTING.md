# Contributing with Claude

The island is generated from open data; people improve it place by place, with photos.
The repository ships an MCP server, `sanpietro`, so that Claude Code can do the tedious parts:
finding photos, measuring, editing, rebuilding and comparing.

## Setup (once)

```bash
git clone https://github.com/AndreaAcanfora/sanpietro && cd sanpietro
make venv                      # Python 3.10+, uv
make world-release             # the published world, ~210 MB: enough for models, photos, screenshots
# or: make world               # ~500 MB of open data, ~15 min, ~3 GB RAM: needed for building corrections
#                              # and hero areas
make client                    # npm ci
cd client && npx playwright install chromium && cd ..   # for screenshots
claude                         # Claude Code asks once to enable the project's MCP server
```

Optional: a free Mapillary client token (mapillary.com/dashboard/developers) in the
environment as `MAPILLARY_TOKEN`, or in `~/.config/sanpietro/mapillary.env` as
`MAPILLARY_TOKEN='MLY|…'`. Mapillary coverage of Carloforte is thin; own photos matter most.

## What you can ask Claude

- "Improve the buildings around Piazza della Repubblica from the photos you can find."
- "Here are my photos of Via XX Settembre in ~/Pictures/carloforte: add them and fix the facades."
- "The church of San Carlo needs a real model: export the context, then help me model it in Blender."

## Tools

| Tool | What it does |
| --- | --- |
| `world_status` | Is the data built, which photo sources are enabled |
| `find_places`, `convert` | Named places; lat/lon to local metres and back |
| `buildings_near`, `building` | Buildings around a point; one building with footprint, heights, facades by compass direction |
| `search_photos`, `photos_for_building` | Open photos nearby (Commons, Panoramax, Mapillary, own), ranked by how well they see the building |
| `get_photo` | Shows the photo to Claude, with its attribution |
| `add_own_photo` | Adds your photo (GPS from EXIF, metadata stripped) as CC BY-SA 4.0 |
| `set_building` | Colours, eave/ridge heights, roof type, windows, hide; sources required |
| `hero_areas`, `set_hero_tree` | Detailed areas such as the piazza dei 4 alberi |
| `export_context` | GLB of the surroundings (terrain + neighbours) to model in place, e.g. in Blender |
| `add_model` | Registers a GLB model (≤ 6 MB, ≤ 150k triangles), can replace generated buildings |
| `rebuild` | Regenerates the touched 1 km chunks, hero areas and models (1–3 min) |
| `screenshot` | Renders the game from a photo's viewpoint, in front of a building, or anywhere |
| `check_contribution` | Validates everything and lists the attributions for the PR |

## Sources and licences

- Allowed: Wikimedia Commons (as licensed), Mapillary (CC BY-SA 4.0), Panoramax (as licensed),
  your own photos (shared as CC BY-SA 4.0), on-site survey notes, OSM/regional open data.
- Refused by the tools: Google Maps / Street View / Earth, Apple Maps, Bing, Yandex.
- Models made from CC BY-SA photos are shared as CC BY-SA 4.0.
- Photos: avoid recognisable faces and number plates; don't photograph private interiors.

## When it goes online

The site is rebuilt on every merge with the world data of the last release (`WORLD_TAG` in
`.github/workflows/pages.yml`). Models (`assets/models`) and the asset library are published from the
merged commit, so they are online a few minutes after the merge. Building corrections, hero areas and
photos of buildings change the generated world: they go online with the next world release
(`make world`, then a new `world-YYYYMMDD` release with `world.tar`).

## Files you change

```
pipeline/overrides/buildings/<id>.json   corrections (one file per building)
pipeline/heroes/<id>.json                detailed areas (trees, sources)
assets/models/<slug>/model.{glb,json}    models
reference/photos/own-*.{jpg,json}        your photos
```
