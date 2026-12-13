---
name: add-model
description: Add or change a model placed in the world (assets/models/<slug>/), a hand-made GLB, a model generated from code (assets/src/), a house rebuilt from photos (assets/src/houses.py) or a room interior; including where it stands, what it replaces, what is solid to walk into, its lamps and its budget. Use for monuments, houses, street furniture groups and interiors that the procedural buildings cannot do.
---

# Add or change a placed model

A model is `assets/models/<slug>/model.glb` + `model.json`. `pipeline/build_models.py` (`make models`) publishes
every model into `client/public/world/models/`; the merged commit publishes them online a few minutes after the
merge, so the published world (`make world-release`) is enough to work on models.

## 1. Which kind

- **Hand-made GLB** (Blender or similar): put it in `assets/models/<slug>/model.glb`. With the MCP server,
  `export_context` gives a GLB of the surroundings to model in place and `add_model` registers the result.
- **Generated from code**: a script in `assets/src/<name>.py` writes the GLB (and often `model.json`). Change the
  script, never the outputs. A new generator must be called from `build_generated_models()` in
  `pipeline/overrides.py`, or it is never published; decide whether its GLB is committed or ignored (`.gitignore`
  lists the generated ones) and stay consistent.
- **A house from photos**: `assets/src/houses.py` with an area file in `assets/src/houses/<area>.json`; read
  `assets/src/houses/README.md` (rectifying the front, openings cut into the wall, objects in front of a wall
  built as models, not left in the texture).
- **An interior** (`"interior": true`): drawn only while the player is inside. The client side
  (`client/src/interior.ts`) is written for Via Caprera 51a today: a new interior also needs game code (skill
  `game-code`).

## 2. model.json

Only the fields in `MODEL_FIELDS` (`pipeline/overrides.py`) are accepted; read their descriptions there. Required:
`name`, `x`, `z`, `license` (`CC BY-SA 4.0`, `CC BY 4.0` or `CC0`), `author`, `sources`.

- **Where**: `x`, `z` (local metres, x east, z south) of the model's origin; `y` only if the origin is not on the
  ground there; `yaw` in radians, 0 = the model's -z faces north; `scale`.
  Measure the position on the 2022 orthophoto (`client/public/world/ortho/`) and the building outlines, not by eye.
- **What it replaces**: `replaces` hides whole generated buildings by id; `"carve": true` cuts the model's `box`
  and `poly` outlines out of the generated blocks at the next world build (a house inside a block); `hide` (boxes
  in the model's frame) hides the old geometry in the client until that build, and the world's walls and fences
  inside them for good (a fence the model rebuilds). Without them the old building shows through the model.
- **Solid**: without `collide` the model is only a picture. `box`/`poly` walls with a `top`, `floor` platforms
  (one per step), `deck` floors above each other and stair flights, `bottom` for walls one walks under. See
  "Walking into models" in `docs/CONTRIBUTING.md`.
- **Lamps**: glass material named `lamp_light`, `lights` where the light goes at night, `clear_lamps` to remove
  the generic street lamps around it; `clear_trees` removes LiDAR trees the model already shows.

## 3. Geometry rules

- Metres, y up, origin on the ground (the model's `y` and the terrain put it in place).
- `trimesh.creation.cylinder` stands on z: use an upright helper (`ycyl` in `assets/src/archiotto.py`) for poles,
  stems, legs and bollards (#105 had them lying in the street).
- Openings are cut into walls and doors set into them, not placed behind or in front of a wall.
- Budget (`pipeline/tests/test_model_budgets.py`): at most 150,000 triangles, 64 materials, textures up to
  2048 px and 6 MB. Merge materials that look the same; one texture atlas rather than many small ones.
- Textures from photos: rectified, objects in front of the wall removed, no faces or number plates.

## 4. Build and look

1. `make models` (`.venv/bin/python pipeline/build_models.py`). Then restore the committed models it regenerated
   if you did not change their source: `git status`, `git checkout -- <path>` (AGENTS.md, mistake 10).
2. Look at it in the game from several sides, from the street at eye height and from above (skill
   `check-in-game`): position, height, nothing floating or sunk, nothing doubled, colours against the photo.
3. Walk into it: walls stop you, floors and steps carry you at the right height. For an interior, the eye is
   1.70 m above its floor and you stand on the floor, not on the street terrain under it.
4. `.venv/bin/python scripts/check_contribution.py` must report `"ok": true`; then the skill `prepare-pr`.
