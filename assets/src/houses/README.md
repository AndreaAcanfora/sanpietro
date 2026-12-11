# Houses rebuilt from the photo survey

Source photos: `reference/to-generate-3d-models/` (the owner's survey of 7 December 2026, iPhone 17 Pro, EXIF with
GPS and compass, CC BY-SA 4.0). One JSON file per area lists the houses; `assets/src/houses.py` turns each into
`assets/models/<slug>/model.{glb,json}`, which `pipeline/build_models.py` publishes like any other model.

```
.venv/bin/python assets/src/houses.py            # every area
.venv/bin/python assets/src/houses.py porcile    # one area
```

Inventories: `inventory/photos.csv` (every photo: position, heading, GPS error, what it shows, the ids of the
buildings and objects in it) and `inventory/buildings.md` (every building and object: status, photos, confidence,
assumptions, temporary elements left out).

## Method

1. **Where.** The camera position comes from the photo's GPS (4-13 m error, in `photos.csv`) and its compass
   heading; the house is then placed on the front line measured on the 2008 LiDAR (a street profile across the
   front: where the DSM jumps from the street to the roof) and on the 2022 10 cm orthophoto. The orthophoto is
   not a true ortho: roofs lean about 3 m north of their foot, so fronts are taken from the LiDAR, not from roof
   edges. The DBGT outlines agree with the LiDAR but cover whole blocks; the split between houses comes from the
   photos (pilasters, colour changes, downpipes) and the roof lines of the orthophoto.
2. **How tall.** Eave and ridge from the LiDAR (DSM minus DTM at the front), checked against the floor count.
3. **The front.** Four photo points that are the corners of a rectangle on the wall (plaster edges, string
   courses, the foot of the wall) are mapped to a front view with a homography (`rectify`). The size of that
   rectangle in metres: width from the footprint, height from the LiDAR. Openings, string courses and balconies
   are then measured on the rectified image with a metric grid (s = metres from the left of the front seen from
   the street, y = metres above the street).
   When the photo sees the wall at an angle and no four corners are clear, `assets/src/vprect.py` finds the
   wall's two vanishing points from its lines and the focal length, and gives a true front view on which the
   rectangle is read; its corners go back to the photo as the `quad` (Via Porcile, Via Solferino). Where the
   rectangle runs out of the photo the texture takes the plaster colour (`walls`), and in a front pieced from
   several photos (`parts`) the photos below show through.
4. **Depth.** The openings are holes in the wall with a back 0.18-0.25 m in, textured with the same photo, and
   plaster reveals; bands stand out 5-7 cm; balconies are a slab on corbels with an iron railing (bars every
   12 cm). Nothing is added that the photo does not show.
5. **What was not photographed** (sides, backs, roofs seen only from above) gets the plaster colour of the front
   and the roof type of the orthophoto, and is marked low confidence.
6. **Objects in front of a wall are models, not texture.** Chairs, plants, signboards, balcony railings and
   anything else standing off the wall must be masked out of the rectified texture and built as 3D models.
   Reconstruct the wall behind them invisibly: inpaint the rectified front (objects removed, wall and
   string courses continued) and composite it back over the rectified photo as `clean_texture`, so doors
   and windows stay exactly where the photo puts them. Plain-colour fills and row interpolation leave
   visible rectangles; Telea inpainting leaves hourglass artefacts on large masks. Measure every
   opening and balcony on the rectified texture itself, so the cut holes and the 3D parts line up exactly
   with the photograph; do not carry over positions from an earlier, differently rectified front.
7. **Privacy.** `mask` blurs areas of the rectified front (boxes in metres): number plates, people. Faces and
   plates are never in a texture.
7. **In the game.** The model's collide outline (up to the eave) is solid for the walker, and `"carve": true`
   cuts that outline out of the generated block footprints at the next world build (`apply_carves` in
   `pipeline/build_buildings.py`), so the rest of the block stays and nothing is doubled. Until the world is
   rebuilt the generated block is still drawn around the model.

### Photogrammetry

Tried first: `pycolmap` 4.2.1 on the 42 Via Garibaldi photos registered only 11 images (746 points). The survey
is one or two photos per front, walking along narrow streets with wide baselines and three different lenses
(14, 24 and 48 mm): not enough overlap for SfM/MVS (COLMAP, OpenMVS, Meshroom). For a photogrammetric model a
house needs 20-40 photos with 60-80 % overlap, from the opposite side of the street, one lens. With this
survey, single-photo rectification on measured geometry is the more accurate method.

## Fields of a house

| Field | Meaning |
| --- | --- |
| `id`, `slug`, `name`, `street`, `civic` | inventory id, model folder, name, street and civic numbers seen in the photos |
| `footprint` | outline in local metres (x east, z south) |
| `anchor` | optional model origin; default the footprint centroid |
| `walls` | plaster colour of the unphotographed walls (`#rrggbb`) |
| `eave` | eave height above the street, metres |
| `roof` | `{"type": "flat", "parapet": 0.3}` or `{"type": "gable", "ridge": 9.5, "color": "#a85a3c"}`; `"axis": [1, 0]` puts the ridge along that direction (default: the long side) |
| `y` | optional height of the model origin, when the street is not the terrain at the anchor |
| `fronts[]` | photographed walls: `edge` (two footprint vertex indices), `photo`, `quad` (pixels TL TR BR BL), `s0 s1 y0 y1` (what the quad covers in metres), `openings`, `bands`, `balconies`, `mask` (boxes `[s0, y0, s1, y1]` blurred, `[s0, y0, s1, y1, "rows"]` reconstructed row by row from the wall either side (objects removed from the wall), `[s0, y0, s1, y1, "#rrggbb"]` filled with a plain colour (only sky or street caught in the rectangle, never an object on a wall), `[s0, y0, s1, y1, band]` filled with the band of wall above, repeated, or `[s0, y0, s1, y1, "left"]` filled with the strip of wall just left of the box, repeated: for a pole or a sign standing in front of a striped wall), `mirror` (the photo shows the right half of a symmetric front from its axis s0: it is flipped onto the left half) |
| `fronts[].parts`, `fronts[].fills` | a front pieced from several photos, when no single photo shows all of it: instead of `photo` and `quad`, `parts` lists `{photo, quad, s0, s1, y0, y1}` pasted, in order, on a canvas of the wall colour; `fills` lists `[s0, y0, s1, y1, "#rrggbb"]` plain areas painted first (a white ground floor, a coloured band) where no photo reaches |
| `openings[]` | `kind` (door, window), `s` (centre), `w`, `y` (sill), `h`, `depth` |
| `bands[]` | string courses and cornices: `y`, `h`, `d` (how far out), `color` |
| `balconies[]` | `s0`, `s1` (ends), `y` (top of the slab), `depth`, `thick`, `corbels` (count), `corbel_h`, `rail_h`, `bar_step`, `color` (stone), `rail` (iron colour) |
| `sources`, `confidence` | copied to the model / the inventory |

## Via Caprera 51a interior

`caprera_interior.glb.b64` and `caprera_interior.json` are Danilo's room behind the Via Caprera 51a doors, published
as the interior model `via_caprera_51a_interno` (pipeline/overrides.py). `caprera_relayout.py` laid it out on his
Planner 5D plan: shell rebuilt on the plan (main room, stanzino alcove, bathroom behind the partition), his furniture
groups moved unchanged where the plan and his videos put them, collision recomputed. It refuses to run twice; to
change the layout again, edit its placements and run it over the asset from before (git history).
