---
name: add-library-asset
description: Add or change a piece of street furniture in the asset library (benches, lamps, bins, bollards, signs, tables, planters, parasols) generated from code in assets/src/library.py into assets/library/<name>.glb, placeable in the game's edit mode and in the detailed areas. Use when an object appears many times or should be placeable by players.
---

# Add a library asset

Every library asset is a Python function in `assets/src/library.py` that returns a `Model`; `ASSETS` (near the end
of the file) maps the asset name to it. `python assets/src/library.py` (`make library`) writes
`assets/library/<name>.glb`, its light copy `<name>_lo.glb` for distance and `assets/library/index.json`, which
the game's edit mode reads. The library GLBs **are committed** (unlike most generated models).

## 1. Look before modelling

From open photos only (AGENTS.md): the contributor's own photos, Commons, Mapillary, Panoramax. Write the main
sizes as named constants at the top of the function, with where they come from ("from IMG_4154: about 0.9 m tall"),
so they can be corrected later. Check whether an existing asset can be reused or parametrised first (`_resin_chair`
makes two chairs; `_pole_sign` makes all the road signs).

## 2. Model it

- Metres, **y up, origin on the ground at the object's foot**; orient it like the similar assets already in the
  file (seats: `SEAT_ASSETS` in `client/src/editor.ts` says which way a sitter faces).
- Use the module's helpers: `lathe` (a profile turned around y), `tube` (along points), `box`, `disc`
  (axis y by default), `uv_quad` (a textured quad). They follow `LOD`, which is how `_lo` gets lighter.
  **Never a bare `trimesh.creation.cylinder` for something upright**: it stands on z (#105).
- Materials: reuse the entries of `MATERIALS` (by name); add one only for a new look. A lamp glass is
  `lamp_light`. Texture images go in `assets/textures/` (from a photo: credit it in `assets/textures/SOURCES.md`) or are
  drawn in code (the `_sign_*` and `_mosaic` functions). Planar UVs tile every 0.3 m; set
  `mesh.metadata["tile"]` for another scale or `mesh.metadata["uv"]` for exact UVs (signs, pictures).
- Budget (`pipeline/tests/test_model_budgets.py`): at most 20,000 triangles, 16 materials, textures up to
  1024 px, 1.5 MB; the `_lo` copy lighter than the full one.

## 3. Register, build, check

1. Add the function to `ASSETS`.
2. `.venv/bin/python assets/src/library.py` prints every asset's triangles and size: check yours is the size you
   meant (a 12 m bench means a unit mistake).
3. `git status`: commit your `<name>.glb`, `<name>_lo.glb`, `index.json`, and nothing else that changed by
   accident (every asset is rewritten: if others changed, find out why before committing).
4. Look at it alone: the game's asset preview `http://localhost:5173/?asset=<name>&yaw=30` (optional `dist`, `h`,
   `night`), from the front and the side (skill `check-in-game`). Upright things must stand upright.
5. Solid for the walker: the edit mode makes a box (or, for things taller than 2.5 m, just the post at the base);
   a structure with posts and walls needs an entry in `STRUCTURES` in `client/src/editor.ts`.
6. Placing it in a detailed area is the skill `hero-area`; then `make test` and the skill `prepare-pr`.
