# San Pietro 1:1 — notes for Claude

Browser game recreating Isola di San Pietro (Carloforte, Sardinia) at 1:1 from open data.
`pipeline/` (Python) builds `client/public/world/`; `client/` is Three.js + Vite.

## Improving the island

The `sanpietro` MCP server (`contrib/server.py`, configured in `.mcp.json`) is the way to
contribute: it finds open reference photos, edits building corrections and models, rebuilds
and takes screenshots. Its instructions describe the loop; `docs/CONTRIBUTING.md` has details.

Rules that always apply:
- Sources must be open: Wikimedia Commons, Mapillary, Panoramax, the contributor's own photos,
  an on-site survey, or the open datasets of the pipeline. Never Google Maps / Street View /
  Earth, Apple Maps or Bing imagery, not even "just to check": their terms forbid deriving
  models. Cite every source in the override or model file.
- Contributions live in `pipeline/overrides/buildings/`, `pipeline/heroes/`, `assets/models/`
  and `reference/photos/`. Do not hand-edit generated files in `client/public/world/`.
- Run `check_contribution` (or `make test`) before opening a pull request, and paste its
  attributions in the PR description.
- Never commit tokens: `MAPILLARY_TOKEN` comes from the environment or
  `~/.config/sanpietro/mapillary.env`.

## Code conventions

Coordinates: UTM 32N metres; the client uses x = east, y = up, z = south relative to
`ORIGIN` (`pipeline/common.py`). Building ids: `osmw<id>` / `osmr<id>` (OSM) or `EDIFC_<n>` (DBGT).
Tests: `make test` (pytest + vitest + tsc).
