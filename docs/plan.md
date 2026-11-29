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
| 4 | Roads, dry-stone walls, vegetation, port and boats | to do |
| 5 | Photo-based touch-ups of the ~500–800 buildings in Carloforte (Blender MCP + overrides) | to do |
| 6 | Landmarks: San Carlo, Torre San Vittorio, tonnara, Capo Sandalo lighthouse… | to do |
| 7 | Gameplay (collisions, scooter, boat), day/night, profiling, publishing | to do |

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

## Open questions

- Licence text of the regional DTM/DSM and of the 2022 coastal orthophoto (the WCS
  capabilities say fees NONE, access constraints NONE).
- A better image for the interior of the island: a regional flight without watermark that
  covers it, or own drone/aerial photos.
- Buildings newer than 2008 have default heights; a newer DSM (MASE LiDAR) would fix them.
