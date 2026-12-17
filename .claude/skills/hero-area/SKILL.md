---
name: hero-area
description: Change a detailed area of the island (pipeline/heroes/<id>.json, written by pipeline/heroes/src/<id>.py) - its street furniture and props, trees measured on the orthophoto, paving and surfaces, wall lanterns, facade details - or create a new one. Use for squares, the waterfront, a bar's dehors, old-town streets.
---

# Change a detailed (hero) area

A hero area is a place modelled in more detail than the procedural town: props from the asset library, trees,
paving and raised surfaces, facade details. Its data is `pipeline/heroes/<id>.json`; `pipeline/build_hero.py`
(`make hero`) turns every area into `client/public/world/hero.json` and `hero/<id>.glb`. It needs the full world
data (`make world`), and it goes online with the next world release, not at the merge: say so to the person.

## 1. Edit the generator, not the JSON

Every area has a generator in `pipeline/heroes/src/`, which writes the JSON: `<id>.py`, except the three
`centro_storico_*` areas, all written by `centro_storico.py`. Change the generator and run it
(`.venv/bin/python pipeline/heroes/src/<name>.py`); a hand edit of the JSON is lost the next time it runs. A new area
gets a new generator; copy the structure of a small one (`bar_napoleone.py`).

## 2. Props: append, never reorder

The shared map on the server keys the props of an area **by their index** (players move and remove objects, and
the server keeps those edits). Inserting a prop in the middle or deleting one shifts every later index, and the
players' edits land on the wrong objects. So:

- **New props go at the end** of the list.
- **Removing or reordering props** needs the maintainer: say which indexes change, so the server's saved edits
  can be checked (`/state`) before the merge.

A prop is `{"asset": <library asset>, "x", "z", "yaw", "dy"}`: world metres, `yaw` in radians (0 = the asset's -z
faces north), `dy` lifts it off the ground. The asset must exist in `assets/library/index.json` (skill
`add-library-asset` for a new one). Generators place props along a measured front with a small helper (`P(s, d)` in
`bar_napoleone.py`: s metres along the wall, d out from it): measure the wall on the 2022 orthophoto and the
building outlines, then place by the photos.

## 3. Trees, surfaces, the rest

- Trees: positions and crown radii measured on the orthophoto, heights from the LiDAR (see an area with `trees`).
- Surfaces: `material`, `color`, `angle` (direction of the pattern), `offset`, and the area's `grid`; see "Old-town
  streets" in `docs/CONTRIBUTING.md`. Raised parts are `planes`; a walker must stand on them at the right height
  (check the feet height in the game).
- Facade details of the area's buildings (openings, balconies, ground floor band) come from the building
  overrides: skill `fix-building`.
- `exclude` / `exclude_points`: where the generic LiDAR trees and street lamps are not drawn.

## 4. Build and look

1. Run the generator, then `cd pipeline && ../.venv/bin/python build_hero.py`.
2. Look at the area in the game from the photos' viewpoints and walk through it (skill `check-in-game`): props on
   the ground (not floating or sunk), facing the right way, nothing doubled with the generic lamps or trees,
   walkable where it should be.
3. `cd pipeline && ../.venv/bin/python check_ground.py --area <id>`: steps between pieces of paving with no
   vertical face drawn on them (a wall, a kerb, a quay face: a step is wanted only there), paving edges hanging
   over the sea, paving past a quay edge. Each spot is printed with x/z: look at it in the game and fix the plane
   or the surface. CI runs it on every pull request and fails when an area gets worse than
   `pipeline/ground_baseline.json`; after a fix, record the lower numbers with `--write-baseline`.
4. `make test`, `.venv/bin/python scripts/check_contribution.py`, then the skill `prepare-pr` (list any prop indexes that
   changed).
