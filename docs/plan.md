# Plan

The island is generated, not modelled by hand: open data gives terrain, imagery and every
footprint; a procedural generator builds the houses; only the buildings people see up close get
corrections, and 30–60 landmarks get hand-made models.

| Phase | Content | Status |
| --- | --- | --- |
| 0 | Data sources, licences, repo, CI | done |
| 1 | Engine prototype: renderer, first-person camera, sea, sky, debug HUD | done (WebGL renderer) |
| 2 | Terrain pipeline: LiDAR mosaic, 250 m tiles, 2 LODs + far terrain, orthophoto | done |
| 3 | Generated buildings: LiDAR heights, roof type, palette, shader windows | done, first pass |
| 4 | Roads, dry-stone walls, vegetation, port and boats | done, first pass |
| 5 | Faithful historic-centre buildings from the PPCS survey, in batches (issue #261) | pilot audit + whole-centre UMI volumes local, unpublished |
| 6 | Landmarks: Torre San Vittorio, Ex Mercato, tonnara, baracca… (San Carlo and Capo Sandalo done) | to do |
| 7 | Gameplay (collisions, scooter, boat), day/night, profiling, publishing | day/night done; the rest to do |

## Decisions taken in phases 0–3

- **Terrain source**: the regional WCS ignores the requested area and the WMS forbids custom
  styles, so heights come from the per-sheet ZIP downloads listed in the WFS layer
  `QU2k_fasciacostiera2008_DTM_DSM1m` (52 sheets cover 100% of the island).
- **Imagery**: the 2022 AGEA orthophoto is watermarked and all rights reserved. The regional
  2022 coastal flight is clean and sharper; its gap in the middle of the island is filled with
  Sentinel-2 cloudless 2016. That area is visibly blurrier (10 m) — see open questions.
- **Building heights**: building DSM minus DTM, 5th–97th percentiles inside the eroded
  footprint. A spread of 0.9–7 m on a footprint under 900 m² means a pitched roof (gable along
  the long side of the minimum rectangle). No LiDAR evidence (built after 2008): `building:levels`
  or a 6.5 m default.
- **Streaming**: a custom heightfield format (int16 cm, 129×129 per tile) instead of 3D Tiles:
  smaller, and the client builds the mesh and the LOD itself. Buildings are light enough
  (~93k triangles) to load all at once.
- **Renderer**: `WebGLRenderer` for now; the custom materials use `onBeforeCompile`. Moving to
  `WebGPURenderer` means porting them to TSL (phase 7).
- **Generator in Python**, not Blender: same output, deterministic, runs in CI. Blender (with the
  Blender MCP) comes in for phases 5 and 6.

## Decisions taken in phase 4

- **Roads as a ground mask, not ribbons**: draped road meshes z-fight and float on a terrain
  that changes LOD. Each tile gets a 512 px mask (asphalt from DBGT road areas and OSM, stone
  paving from pedestrian areas, cover class from DBGT woods/crops and OSM tracks); the terrain
  shader keeps the orthophoto colour and adds close-range texture by class.
- **Walls from DBGT**: 2742 dividing walls (273 km of dry stone), 221 retaining walls and 1948
  fences/hedges, extruded on the 1 m DTM every 3 m; one material, the kind in the vertex alpha
  (dry stone as Voronoi stones, wire fences alpha-tested). Streamed by 1 km chunk within 1.5 km.
- **Trees from the LiDAR canopy model** (DSM minus building DSM): local maxima above 1.2 m,
  dropped next to buildings and where the photo is not vegetation-coloured; about 214k shrubs,
  broadleaf trees and pines (pines inside DBGT conifer woods). Drawn with 6 instanced meshes
  (3 species x 2 LODs) rebuilt around the camera; crown colour half photo, half species.
  On the road (`build_road_trees.py`, run with the models) the bushes and small trees are dropped
  (cars and vans in the canopy model) and the trees leaning over it moved just off the edge.
- **Port**: 40 DBGT port structures extruded (piers, quays, moles, breakwaters); 1095 boats
  moored stern-to along piers and quays where there is water, 202 with a mast; they bob.

## Day and night

- `sunPosition` (`client/src/sun.ts`) is a standard low-precision solar formula (tested against the
  solstice and sunrise/sunset azimuths), with Rome civil time and daylight saving; the game no longer
  uses it for its sky (below).
- The game's day (`client/src/cycle.ts`): one real hour of day, ten minutes of sunset, one hour of
  night and ten minutes of dawn, 140 minutes in all, from the clock (UTC) so that everybody is at the
  same point. The sun is the equinox's all year round (`gameSun` in `client/src/sun.ts`): up due east
  at 06:00, due south at noon 51° up, down due west at 18:00. The cycle runs through its hours fast by
  day (sun above 8°) and by night (below −11°) and slowly between, so the sky turns orange and
  red, the lamps come on and the stars come out over the ten minutes. `?dev&time=` or the admin's
  fixed hours stop the cycle. In the ten minutes the sun spends about two in golden light, five
  on the horizon and three in the blue hour (`DUSK`). With the sun on the horizon the sky shader gets
  more turbidity and haze (orange and red about the sun), and below 1° it gets a sun that sinks a
  quarter as fast as the real one, so the afterglow and the deep blue last instead of going black at
  −2.3°.
- Sky, fog, hemisphere and directional light are keyed on the sun elevation; below the
  horizon the directional light becomes a dim, cool moonlight from a fixed direction (no moon
  phases yet).
- One `night` uniform (0 to 1 through civil twilight) drives lit windows, street lamp heads,
  light pools (128 px per tile, baked from lamp positions) and a far light map.
- Lamps: every ~28 m on paved OSM roads with a building within 45 m (2,338 lamps), then moved off the
  carriageway by `build_lamps.py` (run with the models): to the pavement or the verge on the near side,
  against a facade in lanes with no pavement, clear of parked cars; the light pools are baked again.
  In the old town (the sanpietrini streets) and the town's narrow streets (7 m or less from facade
  to facade) the lamp is a lantern on a cast-iron bracket on the nearest facade, 3.7 m up
  (`lamp_wall_lantern`, from the contributor's photo; `lamp_walls.json`): 162 lanterns.
- The Capo Sandalo flash pattern is illustrative, not the official light characteristic.

## Hero areas

`pipeline/build_hero.py` holds the places modelled beyond the procedural town. First one:
Piazza della Repubblica, the "piazza dei 4 alberi".

| What | Source | Confidence |
| --- | --- | --- |
| Tree positions and crown radius (5.6–7.8 m) | 2022 orthophoto at 12 cm/px | measured |
| Tree height (10.5–12 m) | LiDAR 2008 canopy 9–10 m, plus growth | estimated |
| Tree species: Ficus elastica, aerial roots, round green iron benches | owner's photos, summer 2026 | from photos |
| Building footprints and heights | OSM + DBGT, LiDAR | measured |
| Facades: NW corner (yellow rusticated ground floor, pink upper floors), SW side, San Carlo | owner's photos | from photos |
| Other facades around the square | procedural, Carloforte style | to match with photos |
| Paving (beige-pink slabs), wall lanterns on brackets | owner's photos | style from photos, positions procedural |

To make the facades exact we need street-level photos of the square: own photos, or Mapillary
(CC BY-SA; its API needs a free access token). Google Street View cannot be used as a source.

### Piazza Carlo Emanuele III and the waterfront

From 16 photos of the owner (November 2026) and the 2022 orthophoto:
- reusable asset library in `assets/src/library.py` (GLB, PBR materials): waterfront double lamp,
  swan-neck lamp, four-arm square lamp, quay lantern lamp, cast-iron bin, granite cube, quay
  bollard, café gazebo, table, chair, monument to Carlo Emanuele III. Preview any asset with
  `?asset=<name>`. Sizes are estimated from the photos and kept as constants in the code.
- paving as draped polygons (`surfaces` in the hero JSON): granite slabs with basalt bands,
  porphyry setts, cubetti, gravel beds with basalt edging, concrete quay, zebra crossings, grass.
- props placed at measured positions; ficus microcarpa row, Canary palms (one wrapped in a
  creeper), fan-palm clumps, the flower bed with its curved granite seat.
- facades with real 3D windows and shutters for the five buildings identified in the photos.
- The square is shown without the 2026 works around the statue. Ferries and people are not modelled.

### Via Vittorio Emanuele and the monument

From 16 more photos of the owner (paving and statue close-ups, the street towards San Carlo):
- street heroes: `"street": {"line": [...], "width": W}` in the hero JSON; the open space is the
  line buffer minus the buildings, facades within 2 m of it get the hero details
  (`pipeline/heroes/src/via_vittorio_emanuele.py`).
- terrazzo paving (grey 40 x 40 tiles, pink strips along the fronts and pink bands every 3.2 m);
  the square is porphyry cubetti in fan arcs and stops at the mouth of the street.
- buildings split into parts with different colours: `split_x` (local x of the cuts) and `parts`
  in the override, part ids `<id>#1`, `<id>#2`... from west to east.
- wall lanterns on curled brackets (`lamp_wall_bracket`), monument rebuilt from close-ups
  (basin, octagonal plastered base with marble plaques, sandstone block, two seated figures).
- fixes: the sea plane is now a grid (one huge quad got the depth wrong and the sea showed
  through low streets), the far-terrain mask texture is uploaded with 1-byte alignment, paving
  joints are anti-aliased, paving stays above the client's terrain mesh.
- Not modelled yet: arched shop windows of the civic market corner, café dehors and umbrellas,
  potted ficus; the statue figures are simplified.

### Piazza della Repubblica from the November photos

From 16 more photos of the owner (IMG_4087-4102):
- new buildings missing from OSM and DBGT: overrides with id `add_<name>` and a `footprint` of local
  [x, z] corners (heights from the LiDAR, `eave`/`ridge` to correct them). The block on the south
  side of the square was missing; osmw1571752490 (five houses mapped as one) is replaced by five.
- paving: pink-beige terrazzo slabs in the square and the street, rose and light grey rows across
  the street; trees: two Ficus elastica (west) and two narrow-leaved ficus (east), crown height per tree;
  continuous ring benches with tall slatted backs around raised beds with ground cover.
- cables with hanging bell lamps (`lamp_hanging`, prop kind `cable`), bar furniture (umbrellas, round
  tables, woven chairs, trellis), cast-iron bins, wall lanterns at the positions in the photos
  (`lantern_points` in the hero JSON).
- facade and bell tower of San Carlo as a model (`assets/src/san_carlo.py` -> `assets/models/chiesa_san_carlo`).
- Left out on purpose: the wooden Christmas huts, people, flags, Christmas lights.

### Corso Tagliafico and San Carlo

From photos IMG_4102-4117: the church street as a street hero (`corso_tagliafico`) with its facades
(oratorio, Mini Market palazzo with wine-red shutters, n. 53, n. 57), the facade of San Carlo redone
with two orders (rose window in the upper one) and the bell tower moved to its real place south of the
nave (OSM way 1340049720, now hidden); the south side of the square corrected (palazzo 'dai Giurnoli'
with sandstone ground floor, Bunker with its pergola); cobbled lanes (`cobbles` paving) to the south and
to the stairs; planters, wooden chairs of bar Indere.

### Piazza San Carlo, Via Goito, Via Pastorino

From photos IMG_4117-4123: the bell tower of San Carlo rebuilt from a close-up (shaft with white
pilasters and string courses, clock stage with concave shoulders and medallions, belfry with the bell)
at the LiDAR position and height; a small hero for Piazza San Carlo with Ristorante Mistral, 'Rosso di
Mare', the 1960s corner house of Via Pastorino and the light blue palazzo; setts in Via Goito, fan-laid
granite setts in Via Pastorino, pots and a cast-iron bollard.

### Checking against the orthophoto

`scripts/compare_ortho.py NAME X0 Z0 X1 Z1 [PX_PER_M]` renders the game straight down over a box
(`?top=x0,z0,x1,z1`) at the scale of the 2022 orthophoto and writes them side by side, blended, with the
model's edges, and with building outlines and paving outlines drawn on the photo. The orthophoto is not a
true orthophoto: around Carloforte a point h metres up appears about h x (0.27 E, 0.06 N) metres away from
its foot (bell tower of San Carlo: 27 m, top 7.4 m east), so the render is sheared the same way
(`&lean=0.27,-0.06`) and roofs, crowns and towers can be compared one to one. Ground features (kerbs,
crossings, tree rows) need no correction. The orthophoto also has local distortions of a few metres
(Via Vittorio Emanuele looks less slanted than it is): positions are checked on the 2008 LiDAR, which
is the reference; the orthophoto is used for what the LiDAR cannot show (markings, colours, materials).

### The Cine Teatro Cavallera

Palazzo Cavallera (DBGT EDIFC_89338, "Casa del Proletariato", 1920-22) as a model with its inside
(`assets/src/cavallera.py` -> `assets/models/cineteatro_cavallera`): the four rubble-stone fronts from the open
Commons photos (west, the cinema's entrance; east, on the port, with the restaurant da Andrea, its awning, glass
dehors and two Canary palms; north with the clipped ficus), the roofs from the orthophoto and the LiDAR; inside,
from the historic photo on the building's information panel: the foyer with the box office, the stalls, three
tiers of galleries on cast-iron columns, the proscenium with its painted frieze, the stage with the screen, the
restaurant. Walkable with `deck` shapes (galleries, stair landings and flights) and walls with a `bottom` (the
galleries' parapets): `client/test/cavallera.test.ts` walks from the doors to each gallery and onto the stage.
The south front (no open photo) is drawn like the north one; the shops of the north wing are closed.

## PPCS historic-centre survey (issue #261)

The Comune's Piano Particolareggiato del Centro Storico is a public urban survey of the
historic centre: 110 block sheets (plan 1:500, axonometrics 1:200, photo survey), floor
counts, typology/front/detail catalogues, a colour plan, and All. B1 with the surveyed
surface, volume and height of every UMI (Unita Minima di Intervento). Phase 5 uses it in
batches instead of touching up 500-800 buildings by hand: audit first, then colours and
real floor counts, UMI splits and pocket terraces, then the missing landmarks.

- `pipeline/fetch_ppcs.py` downloads the documents into `data/raw/ppcs` and writes a
  manifest with URL, status, size and sha256. Verified 2026-12-14: Comune page, Elenco
  Elaborati, block sheet 11 and the All. A report download fine; the elaborati/documenti
  ZIPs and the typology catalogue PDF answer 403; All. B1 does not download directly
  (empty reply, https and http), so the pilot UMI table in
  `pipeline/ppcs_isolato11_umi.csv` is transcribed from its indexed copy and marked
  `verified=false` until rechecked on the original PDF. Facts and measurements are used
  with citation (`ppcs:` sources); the drawings are not copied as textures.
- `pipeline/audit_ppcs.py` joins the pilot block's 31 UMI (isolato 11, Via Venezia /
  Via Bruno Danero) to the 10 generated footprints by ordered area partition and compares
  surveyed heights with the generated eave/top read back from the published world.
  First run: 23 secure joins, 8 ambiguous, 0 unmatched; generated eave sits a median
  2.66 m below the surveyed height while the generated top sits 1.41 m above it, i.e.
  merged footprints get too-low eaves (5th-percentile LiDAR) and too-steep pitched roofs.
  The 14.5 m tower UMI 11_10 tops out at 10.9 m generated. Proposed flag threshold for
  later overrides: |delta| > 0.75 m. No generation change in PR 1.
- Pilot volumes (local, not yet published): `pipeline/ppcs_isolato11.json` is the block
  spec (which UMI, in street order, each generated footprint holds, with the footprint
  outlines); the generator (`apply_ppcs_blocks`) and the publish-time step
  (`pipeline/build_ppcs.py`, run by `build_models.py` before the facades) split the
  fused footprints into per-UMI volumes by surveyed area share, eave at the surveyed
  height, ridge rise contained (20-degree slope over the half-depth, capped at 1.5 m,
  flat below 0.35 m: the tav. 11.11 roofs are mostly flat terraces or low pitches).
  Colours stay the fused building's until the colour plan lands. A PPCS wall carries
  alpha code 247/213/179 (front/commercial/back minus 8, kept by `build_facades.py`)
  and the client shader divides its surveyed eave into whole storeys, so no window
  row is clipped under the cornice. Re-audit (`audit_ppcs.py --umi-volumes`) after
  applying locally: delta eave median 0.0 m, 0 of 31 UMI beyond the 0.75 m threshold
  (before: median -2.66 m, 25 of 31 beyond); delta top median +1.22 m, the contained
  ridge rise.
- Whole centre (local, not yet published): the 2024 variant documents on the Comune's
  Municipium server made the full survey downloadable — All. B1 complete (1357 UMI,
  108 isolati; heights verified against the original PDF, isolato 11 identical to the
  pilot transcription), Tav. 8 (numero dei piani), whose filled vector polygons are the
  UMI outlines on a UTM grid (calibration fitted on isolato 11; polygon area / S_UMI
  median 1.001), and the Piano del colore (official F1-F15 facade palette).
  `pipeline/ppcs_extract.py` regenerates `pipeline/ppcs_umi.csv` and
  `pipeline/ppcs_blocks.json` from them: 1309 of 1357 UMI applied across 107 of 108
  isolati, each volume at its surveyed eave with contained ridge, whole-storey windows,
  per-UMI collision outline and a colour-plan colour (assignment deterministic,
  neighbours differ; the plan assigns families, not single houses, so the assignment is
  estimated). 48 UMI stay generated, with reasons recorded: hand models/overrides
  (San Carlo, Cavallera, Hotel Riviera, Istituto Nautico, Repubblica add_*), no Tav. 8
  polygon, H_G_UMI = 0, or polygon area disagreeing with S_UMI. Hero facade skins over
  replaced volumes are dropped at publish. Audit after applying locally: delta eave
  median 0.0 m (before -1.28 m on the 860 UMI measurable in the fused world), 6% beyond
  the 0.75 m threshold (before 73%). Colours render weathered, not as fresh swatches:
  the official palette is desaturated 25% toward luminance and mixed 25% toward warm
  off-white, sampled roofs desaturated 35% and mixed 18% toward warm grey
  (`ppcs.weathered_wall`/`weathered_roof`; the official RGB stay in
  `ppcs_blocks.json`). Geometry: roofs are split by the ridge line and earcut per
  slope (each slope is a plane, so exact), party walls start at the neighbour's eave
  where covered, Tav. 8 polygons simplify at 0.3 m — centre chunks 82,233 -> 50,284
  triangles, chunk 3_0 GLB 8.2 -> 3.4 MB, surveyed eaves unchanged. Still missing: 96 of 110 block sheets, catalogues
  and Tav. 3 plano-altimetrico (403 / not uploaded), pocket terraces, per-UMI surveyed
  colours. Publishing waits on Andrea's go-ahead on the screenshots.

## Open questions

- Licence text of the regional DTM/DSM and of the 2022 coastal orthophoto (the WCS
  capabilities say fees NONE, access constraints NONE).
- A better image for the interior of the island: a regional flight without watermark that
  covers it, or own drone/aerial photos.
- Buildings newer than 2008 have default heights; a newer DSM (MASE LiDAR) would fix them.
