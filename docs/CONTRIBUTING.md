# Contributing

Everyone is welcome: code, fixes to a building, a new model, photos of a street, or just an issue
saying that a place looks wrong. The island is generated from open data and people improve it
place by place, with photos.

## How a contribution gets in

1. Fork the repository and create a branch (`git switch -c via-xx-settembre`).
2. Make the change, run `make test` (and `check_contribution` for island changes).
3. Open a pull request against `main`; the template asks for screenshots and sources.
4. CI (TypeScript, vitest, Vite build, pytest) must be green; the maintainer reviews and
   squash-merges. The site on GitHub Pages updates by itself after the merge.

Not sure where to start? Look at the issues labelled
[`good first issue`](https://github.com/AndreaAcanfora/sanpietro/labels/good%20first%20issue)
or [`help wanted`](https://github.com/AndreaAcanfora/sanpietro/labels/help%20wanted), or open an
issue with the "A place looks wrong" template. Writing in English or Italian is fine.

By contributing you agree that code is released under the MIT licence (`LICENSE`) and photos,
textures and models under CC BY-SA 4.0.

## Code changes (no Claude needed)

```bash
make venv && make client       # Python 3.10+ with uv, Node 22+
make world                     # only for game/pipeline work: ~500 MB of open data, ~15 min, ~3 GB RAM
make dev                       # http://localhost:5173
make test                      # pytest + vitest + tsc, the same checks as CI
```

`client/` is the Three.js + Vite game (TypeScript), `pipeline/` the Python build of the world.
Coordinates and conventions are in the README ("Layout") and in `AGENTS.md`. Keep pull requests
focused on one thing and add a test when you fix a bug in logic that can be tested.

## Working with an AI agent (Claude Code, Muse Code and others)

The instructions for coding agents are in `AGENTS.md` at the root: the rules, the conventions and the mistakes
that already happened, so they do not happen again. Claude Code reads `CLAUDE.md`, which imports it; Muse Code,
Codex, Cursor and most other agents read `AGENTS.md` directly. Keep them in one place: change `AGENTS.md`, not a
copy per tool.

Step-by-step guides for the common jobs are skills in `.claude/skills/<name>/SKILL.md`, loaded by Claude Code and
by Muse Code: `fix-building`, `add-model`, `add-library-asset`, `hero-area`, `game-code`, `check-in-game`,
`prepare-pr`. Ask the agent to use one (`/add-model`, or "use the add-model skill"); `AGENTS.md` also tells it
which one fits which job. A test (`pipeline/tests/test_agent_docs.py`) checks that the skills are well formed and
that every file they name exists, so the instructions do not drift away from the code.

### Muse Code

1. **Trust the workspace.** Muse Code ignores a project's `AGENTS.md`, `CLAUDE.md` and skills until you trust it:
   it asks the first time you open the folder (or start it with `--trust-workspace`). Trust only your own clone.
2. **Add the MCP server.** Muse Code does not read `.mcp.json`: its MCP servers are in your user settings,
   `~/.config/muse/settings.json`. Add this block (merge it into the file if it exists), with the absolute path of
   your clone:

   ```json
   {
     "mcp_servers": {
       "sanpietro": {
         "transport": "stdio",
         "command": "/absolute/path/to/sanpietro/.venv/bin/python",
         "args": ["/absolute/path/to/sanpietro/contrib/server.py"],
         "mode": "optional"
       }
     }
   }
   ```

   `"mode": "optional"` lets Muse Code start without it in other projects (by default a server that fails to start
   stops the run). Check it works by asking for `world_status`.
3. Without the MCP server the work can still be done by hand: the skills say which files to edit and which
   commands to run (`scripts/check_contribution.py` instead of the `check_contribution` tool, `scripts/shot.mjs`
   for screenshots).

# Improving the island with Claude

The repository ships an MCP server, `sanpietro`, so that Claude Code can do the tedious parts:
finding photos, measuring, editing, rebuilding and comparing. You can do the same by hand by
editing the files listed at the end of this page.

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
merged commit, so they are online a few minutes after the merge. Building corrections and
photos of buildings change the generated world: they go online with the next world release
(`make world`, then a new `world-YYYYMMDD` release with `world.tar`). Hero areas
(`pipeline/heroes/*.json`) are published over the release on every deploy
(`pipeline/build_hero_publish.py`: trees, props and paving from the committed JSON,
draped on the published terrain), so a merged hero change is online minutes later;
only its facade-detail mesh waits for the world release.

## Files you change

```
pipeline/overrides/buildings/<id>.json   corrections (one file per building)
pipeline/heroes/<id>.json                detailed areas (trees, sources)
assets/models/<slug>/model.{glb,json}    models
reference/photos/own-*.{jpg,json}        your photos
```

### Performance budgets

Every model must stay within its budget, checked by the tests (`pipeline/tests/test_model_budgets.py`, run by the
CI): a community model (`assets/models/*/model.glb`) at most 150,000 triangles, 64 materials, textures up to
2048 px and 6 MB; a library asset (`assets/library/*.glb`) at most 20,000 triangles, 16 materials, textures up to
1024 px and 1.5 MB, its light copy (`_lo`) lighter than it. `python pipeline/model_budgets.py` lists the heaviest
models. Over budget: split the model, give distant copies fewer triangles, merge materials, shrink textures.

### Walking into models

A model is only a picture unless its `model.json` says where it is solid. `collide` is a list of shapes in
the model's own frame (metres, before `yaw` and `scale`, heights above the model's origin):

```json
"collide": [
  {"box": [-5.7, -0.45, 5.7, 0.8], "top": 16.5},
  {"poly": [[0, 0], [17.4, 0], [17.6, 13.1], [0.6, 16.1]], "top": 8.25},
  {"floor": [-3, -3, 3, 3], "h": 0.2}
]
```

`box` and `poly` are walls the player cannot cross (they can jump on them if lower than a jump); `floor`
is a flat platform the player stands on: give one per step of a flight of stairs or a pedestal.

An interior with floors above each other (a theatre's galleries, a first floor) uses `deck`: a floor the player
stands on only when stepping onto it from close below, so whoever is on the ground floor walks under it. A stair
flight is a deck whose `y` runs from `y[0]` on the `x0` (or `z0`, with `"along": "z"`) side to `y[1]` on the far
side. Walls that start above the ground take a `bottom` (a gallery's parapet, the walls of an upper floor):

```json
{"deck": [0, 0, 2, 10], "y": 4.2},
{"deck": [2, 6, 3.2, 10], "y": [0, 4.2], "along": "z"},
{"box": [2, 0, 2.1, 6], "top": 5.2, "bottom": 4.2}
```

### Lamps that light up at night

A lamp in a model glows at night when its glass uses a material named `lamp_light`. `lights` lists where its
light is, in the model's frame: the nearest lamps then get a warm point light that lights the walls and the
street. `clear_lamps` (m) removes the generic street lamps (a pole every ~28 m by the roads, a lantern on the facades in the old town) around the
model's origin, where the model has the real ones:

```json
"lights": [[0.0, 3.4, 0.55], [12.5, 3.6, 0.55]],
"clear_lamps": 40
```

### Replacing part of a block

`replaces` hides whole generated buildings by id, but the open data often has a whole block as one building.
With `"carve": true` the model's `box` and `poly` outlines are cut out of the generated footprints at the next
world build: the rest of the block stays, and nothing is drawn twice. No ids are needed. As with every change to
the generated world, it shows online after the next world release; until then the block is still drawn around
the model. `assets/src/houses.py` builds street houses this way from photos (`assets/src/houses/README.md`).

A model that replaces a whole building can also hide it in the client meanwhile, with `hide`: boxes
`[x0, z0, x1, z1]` in the model's frame covering the replaced footprint. The generated building's geometry
and collision outline inside them are dropped when the chunks load, so the old textured building does not
show through the model (or block its doors) before the next world release. The Cine Teatro Cavallera does
this for `EDIFC_89338`. The world's walls, fences and hedges inside the boxes are dropped too, drawn and solid:
a model that rebuilds a fence itself (the Istituto Nautico's wall, railing and gate) covers its line with a box.

### Old-town streets

The streets inside the old town (the perimeter of the regional landscape plan, PPR "centri di antica e prima
formazione") are paved as in Carloforte: about 1 m of porphyry-sett pavement along each house front (not raised),
a granite kerb strip, and porphyry cubetti in fan arcs in the middle; lanes narrower than 3.2 m are cubetti
only. The squares, the waterfront, the asphalt streets and the other hero areas are left as they are.
`pipeline/heroes/src/centro_storico.py` writes them as three hero areas (`centro_storico_nord`, `_centro`, `_sud`,
so each loads near the player) from the DBGT street areas and axes and the game's building outlines; run it
again after changing the street data, the asphalt list or a hero area it must leave out.

Hero surfaces take, besides `material`, `color` and `angle` (the direction the pattern runs along), an optional
`offset` `[u, v]` added to the pattern coordinates (the pavement starts at the house front with `v = 0`); a
hero's `grid` (metres, default 1) is the cell its surfaces are cut and draped in, coarser for large areas.

### Road surfaces and zebra crossings

`pipeline/overrides/roads.json` corrects the ground the world is generated with:

- `asphalt`: carriageways drawn as asphalt even where the generated masks say stone paving (the pavements stay
  paved). `pipeline/survey_roads.py` writes them for the streets in its `STREETS` list from the DBGT road areas
  and axes (it needs `make fetch`).
- `crossings`: zebra crossings, one record each, measured on the regional 10 cm orthophoto: centre `x`, `z`,
  `heading` (compass direction of the road, that is of the stripes), `across` (length of the band across the
  road), `depth` (length of the stripes), optional `skew` (degrees the band leans off the perpendicular). Stripes
  are 0.5 m wide every 1 m, as painted in Italy.

`build_models.py` applies the file (through `build_roads.py`) over the published world, so a merged correction is
online without a world rebuild: the masks are repainted where needed and the crossings are drawn by the terrain
shader, exactly on the ground.
